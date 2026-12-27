import Redis from 'ioredis';
import { applyCors, getClientIp } from '../lib/http.js';
import { createMemoryLimiter } from '../lib/rateLimit.js';

// Cache em memória: só ajuda dentro da mesma instância "quente" da função.
// O cache real e compartilhado entre instâncias/cold starts vive no Redis (abaixo).
let cachedData = null;
let cacheTime = 0;
const CACHE_DURATION_SECONDS = 3600;
const CACHE_DURATION = CACHE_DURATION_SECONDS * 1000;
const REDIS_CACHE_KEY = 'instagram_feed_cache';

// O CDN da Vercel absorve quase todo o tráfego (s-maxage); o limite em memória
// só protege contra quem força cache-miss (ex.: query strings aleatórias).
const isRateLimited = createMemoryLimiter({ limit: 10, windowMs: 60 * 1000 });

export default async function handler(req, res) {
    applyCors(req, res, 'GET,OPTIONS');

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET') return res.status(405).json({ error: 'Método não permitido.' });

    const ip = getClientIp(req);
    if (isRateLimited(ip)) {
        console.warn(`Rate limit excedido no Instagram para o IP: ${ip}`);
        return res.status(429).json({ error: 'Muitas tentativas. Aguarde um momento.' });
    }

    // 1) Cache "quente" em memória — mais rápido, mas só existe nesta instância.
    if (cachedData && (Date.now() - cacheTime < CACHE_DURATION)) {
        console.log('⚡ Retornando Instagram do cache em memória da instância.');
        res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
        return res.status(200).json(cachedData);
    }

    let token = process.env.INITIAL_IG_TOKEN;
    let redis = null;

    // quit() pode lançar se a conexão já caiu; nunca deve derrubar a resposta.
    const closeRedis = async () => {
        if (!redis) return;
        const client = redis;
        redis = null;
        await client.quit().catch(() => client.disconnect());
    };

    // Em caso de erro, prefere devolver o último feed bom (mesmo vencido) a uma lista vazia.
    // O CDN guarda essa resposta por 5 min para que, enquanto a API estiver fora,
    // cada visita não dispare uma nova execução da função.
    const respondWithFallback = () => {
        res.setHeader('Cache-Control', 'public, s-maxage=300');
        return res.status(200).json(cachedData ? cachedData : { data: [] });
    };

    try {
        if (process.env.REDIS_URL) {
            redis = new Redis(process.env.REDIS_URL, {
                maxRetriesPerRequest: 1,
                connectTimeout: 2000
            });

            redis.on('error', (err) => {
                console.error(JSON.stringify({
                    level: 'ERROR',
                    type: 'REDIS_CONNECTION_FAILURE',
                    message: 'Falha no Redis. O sistema entrou em fallback (usando token do .env).',
                    details: err.message,
                    timestamp: new Date().toISOString()
                }));
            });

            // 2) Cache compartilhado no Redis — sobrevive a cold starts e é
            // visto por todas as instâncias da function, evitando bater na
            // Graph API do Instagram desnecessariamente.
            try {
                const redisCached = await redis.get(REDIS_CACHE_KEY);
                if (redisCached) {
                    const parsed = JSON.parse(redisCached);
                    cachedData = parsed;
                    // Usa a idade real do dado; antes o relógio era zerado a cada
                    // leitura do Redis, o que somava até 1h extra de feed antigo.
                    cacheTime = Number(parsed.fetchedAt) || Date.now();
                    console.log('⚡ Retornando Instagram do cache do Redis (compartilhado).');
                    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
                    await closeRedis();
                    return res.status(200).json(parsed);
                }
            } catch (ignore) {
                console.log('Cache do Redis indisponível, seguindo para a API do Instagram.');
            }

            try {
                const cachedToken = await redis.get('instagram_token');
                if (cachedToken) token = cachedToken;
            } catch (ignore) {
                console.log("Usando token do arquivo .env");
            }
        }

        if (!token) throw new Error('Token não configurado');

        // A renovação do token é feita pelo cron /api/refresh_ig_token (proativa).
        // Aqui não adianta tentar renovar: um token expirado não pode ser renovado.
        const fields = 'id,caption,media_type,media_url,thumbnail_url,permalink';
        const fetchMedia = async (accessToken) => {
            const url = `https://graph.instagram.com/me/media?fields=${fields}&limit=6&access_token=${encodeURIComponent(accessToken)}`;
            const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
            return { response: r, data: await r.json().catch(() => ({})) };
        };

        let { response, data } = await fetchMedia(token);

        // Se o token do Redis expirou mas INITIAL_IG_TOKEN foi trocado por um novo,
        // usa o novo e o promove para o Redis (senão o token novo seria ignorado).
        const envToken = process.env.INITIAL_IG_TOKEN;
        if (data.error?.code === 190 && envToken && envToken !== token) {
            const retry = await fetchMedia(envToken);
            if (retry.response.ok && Array.isArray(retry.data.data)) {
                ({ response, data } = retry);
                if (redis) {
                    await redis.set('instagram_token', envToken).catch(() => {});
                    console.log('Token do Redis expirado; INITIAL_IG_TOKEN válido foi promovido para o Redis.');
                }
            }
        }

        if (!response.ok || data.error || !Array.isArray(data.data)) {
            const tokenExpired = data.error?.code === 190;
            console.error(JSON.stringify({
                level: 'ERROR',
                type: tokenExpired ? 'INSTAGRAM_TOKEN_EXPIRED' : 'INSTAGRAM_API_ERROR',
                status: response.status,
                code: data.error?.code,
                message: data.error?.message,
                action: tokenExpired
                    ? 'Gere um novo token long-lived no painel da Meta e grave em INITIAL_IG_TOKEN (e na chave instagram_token do Redis).'
                    : undefined,
                timestamp: new Date().toISOString()
            }));
            await closeRedis();
            // Não grava a resposta de erro em nenhum cache.
            return respondWithFallback();
        }

        const payload = { data: data.data, fetchedAt: Date.now() };
        cachedData = payload;
        cacheTime = Date.now();

        if (redis) {
            try {
                await redis.set(REDIS_CACHE_KEY, JSON.stringify(payload), 'EX', CACHE_DURATION_SECONDS);
            } catch (ignore) {
                console.log('Não foi possível gravar o cache no Redis, seguindo apenas com cache em memória.');
            }
            await closeRedis();
        }

        res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
        return res.status(200).json(payload);

    } catch (error) {
        console.error("Erro Geral:", error);
        await closeRedis();
        return respondWithFallback();
    }
}