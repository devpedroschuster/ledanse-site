import { randomUUID } from 'node:crypto';
import { withRedis } from './redis.js';

// Contatos cujo e-mail não pôde ser enviado ficam aqui para não se perderem.
// São dados pessoais: cada chave expira sozinha após 30 dias.
const LEAD_TTL_SECONDS = 30 * 24 * 60 * 60;

// Devolve a chave gravada ("lead:<data>:<id>") ou null se não deu para guardar.
export const saveUndeliveredLead = async (lead) => {
    if (!process.env.REDIS_URL) return null;
    const createdAt = new Date().toISOString();
    const key = `lead:${createdAt}:${randomUUID().slice(0, 8)}`;
    try {
        await withRedis((redis) =>
            redis.set(key, JSON.stringify({ ...lead, createdAt }), 'EX', LEAD_TTL_SECONDS));
        return key;
    } catch (err) {
        console.error('Não foi possível guardar o contato no Redis:', err.message);
        return null;
    }
};
