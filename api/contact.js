// Valida o reCAPTCHA e envia o e-mail no MESMO request, no servidor.
// Antes o captcha era validado aqui, mas o e-mail saía do navegador via EmailJS,
// então bastava chamar o EmailJS direto para pular o captcha.

const ALLOWED_ORIGIN = 'https://ledansecoreografias.com.br';
const ALLOWED_HOSTNAMES = ['ledansecoreografias.com.br', 'www.ledansecoreografias.com.br', 'localhost'];
const EVENT_TYPES = ['Casamento', '15 Anos', 'Formatura', 'Outro'];
const MIN_SCORE = 0.5;

const rateLimit = new Map();
const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS = 3;

const isText = (value, max) =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= max;

const getClientIp = (req) => {
    const fwd = req.headers['x-forwarded-for'];
    if (typeof fwd === 'string' && fwd.length) return fwd.split(',')[0].trim();
    return req.socket?.remoteAddress || 'unknown_ip';
};

const isRateLimited = (ip) => {
    const now = Date.now();
    const entry = rateLimit.get(ip);
    if (!entry || now - entry.startTime >= WINDOW_MS) {
        rateLimit.set(ip, { count: 1, startTime: now });
        return false;
    }
    if (entry.count >= MAX_REQUESTS) return true;
    entry.count++;
    return false;
};

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
        console.warn(`Rate limit excedido no contato para o IP: ${ip}`);
        return res.status(429).json({ error: 'Muitas tentativas. Aguarde 1 minuto e tente novamente.' });
    }

    let body = req.body;
    if (typeof body === 'string') {
        try {
            body = JSON.parse(body);
        } catch {
            return res.status(400).json({ error: 'Requisição inválida.' });
        }
    }

    const { token, nome, email, telefone, tipo_evento, mensagem } = body || {};

    const phoneDigits = typeof telefone === 'string' ? telefone.replace(/\D/g, '') : '';
    if (
        !isText(token, 4000) ||
        !isText(nome, 100) ||
        !isText(email, 150) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !isText(telefone, 20) || phoneDigits.length < 10 || phoneDigits.length > 11 ||
        !EVENT_TYPES.includes(tipo_evento) ||
        !isText(mensagem, 3000)
    ) {
        return res.status(400).json({ error: 'Verifique os dados do formulário e tente novamente.' });
    }

    const recaptchaSecret = process.env.RECAPTCHA_SECRET_KEY;
    const serviceId = process.env.EMAILJS_SERVICE_ID || process.env.VITE_EMAILJS_SERVICE_ID;
    const templateId = process.env.EMAILJS_TEMPLATE_ID || process.env.VITE_EMAILJS_TEMPLATE_ID;
    const publicKey = process.env.EMAILJS_PUBLIC_KEY || process.env.VITE_EMAILJS_PUBLIC_KEY;
    const privateKey = process.env.EMAILJS_PRIVATE_KEY;

    if (!recaptchaSecret || !serviceId || !templateId || !publicKey) {
        console.error('Configuração ausente em /api/contact:', {
            RECAPTCHA_SECRET_KEY: !!recaptchaSecret,
            EMAILJS_SERVICE_ID: !!serviceId,
            EMAILJS_TEMPLATE_ID: !!templateId,
            EMAILJS_PUBLIC_KEY: !!publicKey,
        });
        return res.status(500).json({ error: 'Serviço temporariamente indisponível.' });
    }

    try {
        // 1) reCAPTCHA: parâmetros no body (URLSearchParams), nunca concatenados na URL.
        const verifyResponse = await fetch('https://www.google.com/recaptcha/api/siteverify', {
            method: 'POST',
            body: new URLSearchParams({ secret: recaptchaSecret, response: token, remoteip: ip }),
            signal: AbortSignal.timeout(5000),
        });
        const verification = await verifyResponse.json();

        const passed =
            verification.success === true &&
            typeof verification.score === 'number' && verification.score >= MIN_SCORE &&
            verification.action === 'submit' &&
            ALLOWED_HOSTNAMES.includes(verification.hostname);

        if (!passed) {
            console.warn('reCAPTCHA reprovado:', {
                ip,
                score: verification.score,
                action: verification.action,
                hostname: verification.hostname,
                errors: verification['error-codes'],
            });
            return res.status(403).json({ error: 'Não foi possível confirmar que você não é um robô. Recarregue a página e tente novamente.' });
        }

        // 2) Envio do e-mail pela API REST do EmailJS (só depois do captcha aprovado).
        const emailResponse = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                service_id: serviceId,
                template_id: templateId,
                user_id: publicKey,
                ...(privateKey ? { accessToken: privateKey } : {}),
                template_params: {
                    nome: nome.trim(),
                    email: email.trim(),
                    telefone: telefone.trim(),
                    tipo_evento,
                    mensagem: mensagem.trim(),
                },
            }),
            signal: AbortSignal.timeout(10000),
        });

        if (!emailResponse.ok) {
            const detail = await emailResponse.text().catch(() => '');
            console.error('Falha no EmailJS:', emailResponse.status, detail);
            return res.status(502).json({ error: 'Não foi possível enviar sua mensagem agora.' });
        }

        return res.status(200).json({ success: true });
    } catch (error) {
        console.error('Erro em /api/contact:', error);
        return res.status(500).json({ error: 'Não foi possível enviar sua mensagem agora.' });
    }
}
