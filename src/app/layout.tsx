import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'MarginGuard — Simulator Ketahanan Margin & Prioritas Restock',
  description:
    'Simulasi dampak kenaikan modal, perubahan permintaan pasar, dan prioritas alokasi restock usaha mikro.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-gradient-to-br from-[#E0F2FE] via-[#F0F9FF] to-[#DBEAFE] text-[#0C2340] antialiased selection:bg-sky-200 selection:text-sky-950">
        {children}
      </body>
    </html>
  );
}