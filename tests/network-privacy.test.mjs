import { describe, expect, test } from 'bun:test';
import { formatMacAddressForDisplay } from '../src/network/privacy.ts';

describe('MAC address display privacy', () => {
  test('masks the first three octets by default', () => {
    expect(formatMacAddressForDisplay('aa:bb:cc:dd:ee:ff')).toBe('XX:XX:XX:DD:EE:FF');
  });

  test('reveals a normalized address only when explicitly requested', () => {
    expect(formatMacAddressForDisplay('aa:bb:cc:dd:ee:ff', true)).toBe('AA:BB:CC:DD:EE:FF');
  });

  test('does not echo malformed addresses', () => {
    expect(formatMacAddressForDisplay('not-a-mac', true)).toBe('MAC unavailable');
    expect(formatMacAddressForDisplay('00:00:00:00:00:0g')).toBe('MAC unavailable');
  });
});
