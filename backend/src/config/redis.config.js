import { createClient } from "redis";

const client = createClient({
    username: "default",
    password: process.env.REDIS_PASSWORD,
    socket: {
        host: process.env.REDIS_HOST,
        port: Number(process.env.REDIS_PORT) || undefined,
    },
});

client.on("error", (error) => console.error("Redis client error:", error.message));

let connectionPromise;

export async function connectRedis() {
    if (client.isReady) return true;
    if (connectionPromise) return connectionPromise;

    connectionPromise = client.connect()
        .then(() => true)
        .catch((error) => {
            console.error("Redis connection failed; chat rate limiting is unavailable:", error.message);
            return false;
        })
        .finally(() => {
            connectionPromise = undefined;
        });

    return connectionPromise;
}

export async function disconnectRedis() {
    if (client.isOpen) await client.quit();
}

export class RedisUnavailableError extends Error {
    constructor() {
        super("Redis is unavailable");
        this.name = "RedisUnavailableError";
    }
}

const incrementWithExpiry = `
local count = redis.call("INCR", KEYS[1])
if count == 1 then
    redis.call("EXPIRE", KEYS[1], ARGV[1])
end
return count
`;

export function createChatRateLimiter(redisClient) {
    return async function consumeChatRateLimit(userId, limit = 5, windowSeconds = 10) {
        if (!redisClient.isReady) throw new RedisUnavailableError();

        const count = await redisClient.eval(incrementWithExpiry, {
            keys: [`chat-rate-limit:${userId}`],
            arguments: [String(windowSeconds)],
        });

        return Number(count) <= limit;
    };
}

export const consumeChatRateLimit = createChatRateLimiter(client);

export default client;