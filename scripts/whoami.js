import { prepareIdentity } from "../src/identity/launch.js";

const role = process.env.ROLE || "consumer";
const id = prepareIdentity(role);

const { startQVACProvider, stopQVACProvider, close } = await import("@qvac/sdk");
const res = await startQVACProvider({});
console.log(`role : ${role}`);
console.log(`seed : keys/${role}.seed`);
console.log(`key  : ${res?.publicKey}`);
console.log(`\nEnroll on the Hub:  KEY=${res?.publicKey} NAME=${role} npm run enroll`);
await stopQVACProvider?.().catch(() => {});
await close?.().catch(() => {});
process.exit(0);
