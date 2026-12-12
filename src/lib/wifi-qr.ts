/**
 * The text a phone camera reads from a Wi-Fi QR code ("WIFI:S:<name>;T:WPA;P:<password>;;").
 * Backslash, semicolon, comma, colon and double quote must be escaped in the name and password.
 */
export function wifiQrPayload(ssid: string, password: string, security: 'WPA' | 'WEP' | 'nopass' = password ? 'WPA' : 'nopass'): string {
  const esc = (v: string) => v.replace(/([\;,:"])/g, '\\$1');
  return `WIFI:S:${esc(ssid)};T:${security};${security === 'nopass' ? '' : `P:${esc(password)};`}H:false;;`;
}
