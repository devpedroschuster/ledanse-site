// Utilitários HTTP compartilhados pelas funções em /api.
// Fica fora de /api para a Vercel não publicar este arquivo como rota.

export const ALLOWED_ORIGINS = [
    'https://www.ledansecoreografias.com.br',
    'https://ledansecoreografias.com.br',
];

// Libera CORS só para os domínios do site. Requisições do próprio site são
// same-origin e não dependem disso; o objetivo é impedir que outros sites usem
// estes endpoints a partir do navegador dos visitantes deles.
export const applyCors = (req, res, methods) => {
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', methods);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
};

export const getClientIp = (req) => {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.length) return forwarded.split(',')[0].trim();
    const realIp = req.headers['x-real-ip'];
    if (typeof realIp === 'string' && realIp.length) return realIp.trim();
    return req.socket?.remoteAddress || 'unknown_ip';
};
