import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

// upi://pay link that any UPI app (GPay, PhonePe, Paytm, BHIM) opens; with an amount it is filled in for the payer
export const upiLink = ({ upiId, name, amount, note }) => {
  // Plain "@" and %20 for spaces: some UPI apps don't decode %40 or "+"
  const parts = [`pa=${upiId.trim()}`, `pn=${encodeURIComponent(name || '')}`];
  if (amount > 0) parts.push(`am=${Number(amount).toFixed(2)}`);
  parts.push('cu=INR');
  if (note) parts.push(`tn=${encodeURIComponent(note)}`);
  return `upi://pay?${parts.join('&')}`;
};

export default function UpiQr({ upiId, name, amount, note, size = 128, className = '' }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    if (!upiId) return;
    QRCode.toDataURL(upiLink({ upiId, name, amount, note }), { width: size * 2, margin: 1, errorCorrectionLevel: 'M' })
      .then(setSrc)
      .catch(() => setSrc(''));
  }, [upiId, name, amount, note, size]);
  if (!upiId || !src) return null;
  return <img src={src} alt={`UPI QR for ${upiId}`} width={size} height={size} className={className} />;
}
