import './globals.css';

export const metadata = { title: 'Secret Santa dos Danados' };

export default function Layout({ children }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
