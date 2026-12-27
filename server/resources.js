"use strict";

const {OWNER_ID,AMBER} = require("./progression");
const CURRENCY = 1, ENERGY = 2, MATERIALS = 4, ALL = 7;

function flags(s) {
  if (s.id === OWNER_ID) return process.env.UNLIMITED_CURRENCY === "0" ? 0 : ALL;
  return (s.profile?.resourceFlags || 0) & ALL;
}

function setFlags(s, value) {
  if (s.id === OWNER_ID || !Number.isInteger(value) || value < 0 || value > ALL) return false;
  if (flags(s) === value) return false;
  s.profile.resourceFlags = value;
  return true;
}

// Only project virtual amounts onto outgoing packets. Never save them to the wallet.
function display(s) {
  const mask = flags(s);
  const gold = mask & CURRENCY ? Math.max(s.gold,99999999) : s.gold;
  const diamond = mask & CURRENCY ? Math.max(s.diamond,9999999) : s.diamond;
  const parts = entries => Array.from(entries, ([idx,val]) => ({
    idx, val: mask & MATERIALS ? {...val, Piece:Math.max(val.Piece || 0,99999)} : val
  }));
  return {
    gold, diamond, parts,
    amber: Math.max(s.defaultItems?.get(AMBER) || 0, mask & MATERIALS ? 99999 : 0),
    currency: Array.from(s.currency, ([idx,val]) => ({
      idx, val: idx === 1227894833 ? gold : idx === 1227894834 ? diamond : val
    })),
    mobility: mask & ENERGY ? Math.max(s.mobility,999) : s.mobility,
    keys: mask & ENERGY ? Math.max(s.rogueKeyNum,999) : s.rogueKeyNum
  };
}

module.exports = {flags, setFlags, display, CURRENCY, ENERGY, MATERIALS};
