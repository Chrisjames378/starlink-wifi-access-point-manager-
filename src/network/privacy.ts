const MAC_ADDRESS_PATTERN = /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i;

/**
 * Masks the first three octets of a MAC address unless an authorized viewer
 * explicitly chooses to reveal it. Invalid values are never echoed back.
 */
export function formatMacAddressForDisplay(value: string, reveal = false): string {
  if (typeof value !== 'string' || !MAC_ADDRESS_PATTERN.test(value)) return 'MAC unavailable';
  const normalized = value.toUpperCase();
  if (reveal) return normalized;
  return `XX:XX:XX:${normalized.slice(9)}`;
}
