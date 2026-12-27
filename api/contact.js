// Valida o reCAPTCHA e envia o e-mail no MESMO request, no servidor.
// Antes o captcha era validado aqui, mas o e-mail saía do navegador via EmailJS,
// então bastava chamar o EmailJS direto para pular o captcha.

import { applyCors, getClientIp } from '../lib/http.js';
import { saveUndeliveredLead } from '../lib/leads.js';
import { formatBrPhone, isBrPhone } from '../lib/phone.js';
import { createMemoryLimiter, isRateLimitedRedis } from '../lib/rateLimit.js';
import { withRedis } from '../lib/redis.js';

const ALLOWED_HOSTNAMES = ['ledansecoreografias.com.br', 'www.ledansecoreografias.com.br', 'localhost'];
const EVENT_TYPES = ['Casamento', '15 Anos', 'Formatura', 'Outro'];
const MIN_SCORE = 0.5;

const RATE_LIMIT = 3;
const RATE_WINDOW_SECONDS = 60;
const memoryLimiter = createMemoryLimiter({ limit: RATE_LIMIT, windowMs: RATE_WINDOW_SECONDS * 1000 });

// Limite compartilhado via Redis; se o Redis não estiver disponível, cai para memória.
const isRateLimited = async (ip) => {
    if (!process.env.REDIS_URL) return memoryLimiter(ip);
    try {
        return await withRedis((redis) =>
            isRateLimitedRedis(redis, { scope: 'contact', key: ip, limit: RATE_LIMIT, windowSeconds: RATE_WINDOW_SECONDS }));
    } catch (err) {
        console.warn('Rate limit no Redis indisponível, usando memória:', err.message);
        return memoryLimiter(ip);
    }
};

// Envia pela API REST do EmailJS. Lança erro se o e-mail não foi aceito.
const sendEmail = async ({ serviceId, templateId, publicKey, privateKey }, lead) => {
    const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            service_id: serviceId,
            template_id: templateId,
            user_id: publicKey,
            ...(privateKey ? { accessToken: privateKey } : {}),
            template_params: lead,
        }),
        signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
        const detail = await response.text().catch(() => '');
        throw new Error(`EmailJS ${response.status}: ${detail}`);
    }
};

const isText = (value, max) =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export default async function handler(req, res) {
    applyCors(req, res, 'POST,OPTIONS');
    res.setHeader('Cache-Control', 'no-store');

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'POST') return res.status(405).json({ error: 'Método não permitido.' });

    const ip = getClientIp(req);
    if (await isRateLimited(ip)) {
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

    if (
        !isText(token, 4000) ||
        !isText(nome, 100) ||
        !isText(email, 150) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !isText(telefone, 25) || !isBrPhone(telefone) ||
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

        // 2) Envio do e-mail, só depois do captcha aprovado.
        const lead = {
            nome: nome.trim(),
            email: email.trim(),
            telefone: formatBrPhone(telefone),
            tipo_evento,
            mensagem: mensagem.trim(),
        };
        try {
            await sendEmail({ serviceId, templateId, publicKey, privateKey }, lead);
        } catch (error) {
            // Guarda o contato para a LeDanse poder responder mesmo assim. O log
            // leva só a chave do Redis, nunca os dados da pessoa.
            const leadKey = await saveUndeliveredLead(lead);
            console.error(JSON.stringify({
                level: 'ERROR',
                type: 'CONTACT_EMAIL_FAILED',
                reason: error.message,
                leadKey,
                action: leadKey
                    ? 'E-mail não enviado. O contato está no Redis, na chave leadKey, por 30 dias.'
                    : 'E-mail não enviado e o contato NÃO pôde ser guardado.',
                timestamp: new Date().toISOString(),
            }));
            return res.status(502).json({ error: 'Não foi possível enviar sua mensagem agora. Fale conosco pelo WhatsApp.' });
        }

        return res.status(200).json({ success: true });
    } catch (error) {
        console.error('Erro em /api/contact:', error);
        return res.status(500).json({ error: 'Não foi possível enviar sua mensagem agora.' });
    }
}
