import Redis from 'ioredis';

// Renovação PROATIVA do token long-lived do Instagram (válido por 60 dias).
// Um token já expirado não pode ser renovado, então isso precisa rodar antes
// do vencimento. É chamado pelo Vercel Cron (ver "crons" em vercel.json), que
// envia "Authorization: Bearer <CRON_SECRET>".

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    const cronSecret = process.env.CRON_SECRET;
    if (!cronSecret || req.headers.authorization !== `Bearer ${cronSecret}`) {
        return res.status(401).json({ ok: false });
    }

    if (!process.env.REDIS_URL) {
        console.error('IG_TOKEN_REFRESH: REDIS_URL não configurada; o token renovado não teria onde ser salvo.');
        return res.status(500).json({ ok: false, error: 'redis_not_configured' });
    }

    const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 5000 });
    redis.on('error', (err) => console.error('IG_TOKEN_REFRESH: erro no Redis:', err.message));

    try {
        const redisToken = await redis.get('instagram_token');
        const envToken = process.env.INITIAL_IG_TOKEN;
        // Tenta o token do Redis primeiro; se ele estiver expirado, tenta o da variável
        // de ambiente (caso alguém tenha gerado um token novo na Meta e trocado lá).
        const candidates = [...new Set([redisToken, envToken].filter(Boolean))];
        if (!candidates.length) {
            console.error('IG_TOKEN_REFRESH: nenhum token no Redis nem em INITIAL_IG_TOKEN.');
            return res.status(500).json({ ok: false, error: 'no_token' });
        }

        let response;
        let data = {};
        for (const candidate of candidates) {
            const url = `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(candidate)}`;
            response = await fetch(url, { signal: AbortSignal.timeout(10000) });
            data = await response.json().catch(() => ({}));
            if (response.ok && data.access_token) break;
        }

        if (!response.ok || !data.access_token) {
            // Se o token já expirou (code 190), só um token novo gerado no painel da Meta resolve.
            console.error('IG_TOKEN_REFRESH: falha ao renovar o token.', {
                status: response.status,
                code: data.error?.code,
                message: data.error?.message,
            });
            return res.status(502).json({ ok: false, error: 'refresh_failed', code: data.error?.code });
        }

        await redis.set('instagram_token', data.access_token);
        const days = data.expires_in ? Math.round(data.expires_in / 86400) : null;
        console.log(`IG_TOKEN_REFRESH: token renovado, expira em ~${days} dias.`);
        return res.status(200).json({ ok: true, expires_in_days: days });
    } catch (error) {
        console.error('IG_TOKEN_REFRESH: erro inesperado:', error);
        return res.status(500).json({ ok: false, error: 'unexpected' });
    } finally {
        await redis.quit().catch(() => redis.disconnect());
    }
}
