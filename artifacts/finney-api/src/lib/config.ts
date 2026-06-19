import "./env";

const rawPort = process.env.PORT;
if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}
export const PORT = Number(rawPort);
if (Number.isNaN(PORT) || PORT <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

const secret = process.env.JWT_SECRET;
if (!secret) {
  throw new Error(
    "JWT_SECRET environment variable is required but was not provided. " +
    "Please configure JWT_SECRET in your environment variable settings or .env file."
  );
}
export const JWT_SECRET = secret;
