import React, { Suspense } from "react"
import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import { SiteAnalytics } from '@/components/site-analytics'
import { Providers } from './providers'
import { InstallApp } from '@/components/install-app'
import { CATCH_INSTALL_PROMPT } from '@/lib/install-prompt'
import './globals.css'

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: 'Shuletech Exam System',
  description: 'Multi-school exam marks management system',
  generator: 'v0.app',
  // The manifest link is added by components/install-app.tsx: each school, and
  // its admin portal, installs as its own app.
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'Shuletech',
  },
  formatDetection: {
    telephone: false,
  },
}

export const viewport: Viewport = {
  themeColor: '#0D9488',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" className="bg-background light">
      <head>
        <script dangerouslySetInnerHTML={{ __html: CATCH_INSTALL_PROMPT }} />
        <link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />
        <link rel="icon" type="image/png" sizes="512x512" href="/icon-512.png" />
        <link rel="apple-touch-icon" sizes="192x192" href="/icon-192.png" />
        <link rel="apple-touch-icon" sizes="512x512" href="/icon-512.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="mobile-web-app-capable" content="yes" />
      </head>
      <body className={`${inter.variable} font-sans antialiased bg-background text-foreground`}>
        <Providers>
          {children}
          <Suspense fallback={null}>
            <InstallApp />
          </Suspense>
        </Providers>
        <SiteAnalytics />
      </body>
    </html>
  )
}
