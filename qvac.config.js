// QVAC runtime configuration.
//
// `swarmRelays` are blind-relay nodes that help peers connect through NAT/firewalls.
// They are a LAN/NAT *safety net* and are OFF by default: the Triage Mesh demo runs
// same-room over local Hyperswarm, so no relays are needed. For any real deployment
// you MUST supply your own or trusted public relay keys (mock keys will not work).
//
// Docs: https://docs.qvac.tether.io/p2p-capabilities/blind-relays/
export default {
  // swarmRelays: ["<relay-public-key-hex>", "<relay-public-key-hex>"],
};
