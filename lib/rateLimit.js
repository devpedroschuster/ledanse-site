// Rate limit por IP em janela fixa.
// - Com Redis: contador compartilhado entre todas as instâncias da função
//   (INCR + EXPIRE), então o limite vale de verdade, inclusive após cold starts.
// - Sem Redis (ou se ele falhar): contador em memória da instância, com limpeza
//   das entradas vencidas para o Map não crescer sem limite.

const MAX_MEMORY_ENTRIES = 5000;

export const createMemoryLimiter = ({ limit, windowMs }) => {
    const hits = new Map();

    const purgeExpired = (now) => {
        for (const [key, entry] of hits) {
            if (now - entry.startTime >= windowMs) hits.delete(key);
        }
    };

    return (key) => {
        const now = Date.now();
        if (hits.size >= MAX_MEMORY_ENTRIES) purgeExpired(now);

        const entry = hits.get(key);
        if (!entry || now - entry.startTime >= windowMs) {
            hits.set(key, { count: 1, startTime: now });
            return false;
        }
        if (entry.count >= limit) return true;
        entry.count++;
        return false;
    };
};

// Retorna true se o IP passou do limite. Lança erro se o Redis falhar,
// para quem chamou decidir usar o limitador em memória.
export const isRateLimitedRedis = async (redis, { scope, key, limit, windowSeconds }) => {
    const redisKey = `rl:${scope}:${key}`;
    const count = await redis.incr(redisKey);
    if (count === 1) await redis.expire(redisKey, windowSeconds);
    return count > limit;
};
