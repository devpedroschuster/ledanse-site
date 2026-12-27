import Redis from 'ioredis';

// Abre uma conexão curta, executa fn(redis) e sempre fecha. Lança erro se o
// Redis falhar: quem chama decide o que fazer.
export const withRedis = async (fn) => {
    const redis = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 2000 });
    redis.on('error', () => {}); // o erro do comando já chega a quem chamou
    try {
        return await fn(redis);
    } finally {
        await redis.quit().catch(() => redis.disconnect());
    }
};
