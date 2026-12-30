// Searches that go through another service instead of straight to the
// source. The server calls every source itself, so nothing is relayed here;
// the demo swaps this file for one that sends Microsoft Learn and Brave
// searches through the AI proxy (client/src/demo/agents/shims/researchRelay.js).

// A function (query, signal) -> the source's JSON, or null to call the source directly
const relayFor = () => null;

// Whether the relay can search the whole web (Brave)
const relayBrave = () => false;

// Asks the relay what it offers; nothing to ask here
const refreshRelay = async () => {};

module.exports = { relayFor, relayBrave, refreshRelay };
