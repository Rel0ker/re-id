import type { Metadata } from "next";
import "./globals.css";


export const metadata: Metadata = {
  title: "re-id",
  description: "Единый сервис авторизации",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="ru"
      className="h-full antialiased"
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
