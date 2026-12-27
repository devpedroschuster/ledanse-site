// Rate limit por IP em janela fixa.
// - Com Redis: contador compartilhado entre todas as instâncias da função
//   (SET NX EX + INCR), então o limite vale de verdade, inclusive após cold starts.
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
//
// O prazo é definido junto com a criação da chave, na mesma transação. Com INCR
// e EXPIRE separados, uma queda entre os dois deixava o IP bloqueado para sempre.
export const isRateLimitedRedis = async (redis, { scope, key, limit, windowSeconds }) => {
    const redisKey = `ratelimit:${scope}:${key}`;
    const results = await redis.multi()
        .set(redisKey, 0, 'EX', windowSeconds, 'NX')
        .incr(redisKey)
        .exec();
    const [err, count] = results[1];
    if (err) throw err;
    return count > limit;
};
