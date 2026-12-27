import test, { beforeEach, mock } from 'node:test';
import assert from 'node:assert/strict';

// Redis falso em memória, com transação e falha simulada.
const store = new Map();
let redisDown = false;
class FakeRedis {
    on() {}
    disconnect() {}
    async quit() {}
    run(fn) { if (redisDown) throw new Error('redis fora do ar'); return fn(); }
    applySet(key, value, args) {
        if (args.includes('NX') && store.has(key)) return null;
        const ttl = args.includes('EX') ? args[args.indexOf('EX') + 1] : -1;
        store.set(key, { value, ttl });
        return 'OK';
    }
    async get(key) { return this.run(() => store.get(key)?.value ?? null); }
    async set(key, value, ...args) { return this.run(() => this.applySet(key, value, args)); }
    multi() {
        const queue = [];
        const chain = {
            set: (key, value, ...args) => { queue.push(() => this.applySet(key, value, args)); return chain; },
            incr: (key) => { queue.push(() => ++store.get(key).value); return chain; },
            exec: async () => this.run(() => queue.map((command) => [null, command()])),
        };
        return chain;
    }
}
mock.module('ioredis', { defaultExport: FakeRedis });
mock.method(console, 'error', () => {});
mock.method(console, 'warn', () => {});
mock.method(console, 'log', () => {});

Object.assign(process.env, {
    REDIS_URL: 'redis://fake',
    RECAPTCHA_SECRET_KEY: 'secret',
    EMAILJS_SERVICE_ID: 'service',
    EMAILJS_TEMPLATE_ID: 'template',
    EMAILJS_PUBLIC_KEY: 'public',
    INITIAL_IG_TOKEN: 'token',
});
const { default: contact } = await import('../api/contact.js');
const { default: instagram } = await import('../api/instagram.js');

const reply = (body, status = 200) => ({
    ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body),
});
const human = { success: true, score: 0.9, action: 'submit', hostname: 'www.ledansecoreografias.com.br' };
let captcha;
let email;
let sent;

beforeEach(() => {
    store.clear();
    redisDown = false;
    captcha = human;
    email = () => reply('OK');
    sent = [];
    console.error.mock.resetCalls();
    globalThis.fetch = async (url, options) => {
        if (String(url).includes('siteverify')) return reply(captcha);
        if (String(url).includes('emailjs')) {
            sent.push(JSON.parse(options.body));
            return email();
        }
        return reply({ error: { code: 190, message: 'expired' } }, 400); // Instagram fora
    };
});

const call = async (handler, req) => {
    const res = {
        statusCode: 200, headers: {},
        setHeader(name, value) { this.headers[name] = value; },
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; },
        end() { return this; },
    };
    await handler({ headers: {}, socket: {}, ...req }, res);
    return res;
};
let ipCounter = 0;
const valid = {
    token: 't', nome: ' Maria ', email: 'maria@example.com', telefone: '+55 51 99999-1234',
    tipo_evento: 'Casamento', mensagem: 'Olá',
};
const post = (body = valid, ip = `10.0.0.${++ipCounter}`) =>
    call(contact, { method: 'POST', body, headers: { 'x-forwarded-for': ip } });
const leads = () => [...store.entries()].filter(([key]) => key.startsWith('lead:'));

test('envia o e-mail com o telefone normalizado e não guarda nada', async () => {
    const res = await post();
    assert.equal(res.statusCode, 200);
    assert.deepEqual(sent[0].template_params, {
        nome: 'Maria', email: 'maria@example.com', telefone: '(51) 99999-1234', tipo_evento: 'Casamento', mensagem: 'Olá',
    });
    assert.equal(leads().length, 0);
});

test('recusa dados inválidos sem enviar', async () => {
    for (const change of [{ telefone: '(55) 51999-5986' }, { nome: '' }, { email: 'x' }, { tipo_evento: 'Outra' }, { mensagem: 'a'.repeat(3001) }]) {
        assert.equal((await post({ ...valid, ...change })).statusCode, 400, JSON.stringify(change).slice(0, 60));
    }
    assert.equal((await post('{ruim')).statusCode, 400);
    assert.equal(sent.length, 0);
});

test('captcha reprovado não envia nem guarda o contato', async () => {
    for (const change of [{ success: false }, { score: 0.1 }, { action: 'x' }, { hostname: 'evil.com' }]) {
        captcha = { ...human, ...change };
        assert.equal((await post()).statusCode, 403);
    }
    assert.equal(sent.length, 0);
    assert.equal(leads().length, 0);
});

test('guarda o contato por 30 dias se o EmailJS recusar ou não responder', async () => {
    for (const failure of [() => reply('Gmail_API: Invalid grant', 412), () => { throw new Error('timeout'); }]) {
        store.clear();
        console.error.mock.resetCalls();
        email = failure;
        const res = await post();
        assert.equal(res.statusCode, 502);
        assert.match(res.body.error, /WhatsApp/);
        const [[key, { value, ttl }]] = leads();
        assert.equal(ttl, 30 * 24 * 60 * 60);
        assert.equal(JSON.parse(value).telefone, '(51) 99999-1234');
        const log = console.error.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
        assert.ok(log.includes(key), 'o log aponta a chave');
        assert.ok(!log.includes('maria@example.com') && !log.includes('99999-1234'), 'o log não expõe dados pessoais');
    }
});

test('sem Redis e sem EmailJS, ainda responde com o caminho do WhatsApp', async () => {
    redisDown = true;
    email = () => reply('erro', 500);
    const res = await post();
    assert.equal(res.statusCode, 502);
    assert.match(res.body.error, /WhatsApp/);
});

test('rate limit: bloqueia o 4º envio e a chave sempre nasce com prazo', async () => {
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await post(valid, '9.9.9.9')).statusCode);
    assert.deepEqual(codes, [200, 200, 200, 429]);
    assert.equal(store.get('ratelimit:contact:9.9.9.9').ttl, 60);
});

test('rate limit: com o Redis fora, usa a memória', async () => {
    redisDown = true;
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await post(valid, '8.8.8.8')).statusCode);
    assert.deepEqual(codes, [200, 200, 200, 429]);
});

test('Instagram fora do ar: lista vazia com cache curto no CDN', async () => {
    const res = await call(instagram, { method: 'GET' });
    assert.deepEqual(res.body, { data: [] });
    assert.equal(res.headers['Cache-Control'], 'public, s-maxage=300');
});
