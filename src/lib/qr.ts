import QRCode from 'qrcode';

export function generateQrSvg(text: string, size = 160): Promise<string> {
  return QRCode.toString(text, { type: 'svg', width: size, margin: 4, errorCorrectionLevel: 'M' });
}

export function buildUpiUri(params: { pa: string; pn: string; am: string; tn: string }): string {
  const query = new URLSearchParams({ ...params, cu: 'INR' });
  return `upi://pay?${query.toString().replaceAll('+', '%20')}`;
}
