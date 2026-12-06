import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Custom Web HTML Document Shell for EZdev
 *
 * Ensures every server-rendered or statically exported web route ships with:
 * - Explicit `<html lang="en">` for screen readers and search engines
 * - Default `<title>`, meta description, Open Graph preview tags, and PWA manifest link
 * - Accessible keyboard `:focus-visible` outlines and `prefers-reduced-motion` support
 * - Zero horizontal overflow on narrow mobile viewports (320px+)
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        <title>EZdev — AI Code Workspace &amp; Synapse Graph</title>
        <meta
          name="description"
          content="Build and understand code with AI in an isolated browser sandbox. Explore dependencies in Synapse Graph and review every Dev0 Agent change with automatic Restore Points."
        />
        <meta name="theme-color" content="#10B981" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="EZdev" />
        <meta property="og:title" content="EZdev — AI Code Workspace &amp; Synapse Graph" />
        <meta
          property="og:description"
          content="Isolated browser code workspace with Dev0 Agent, Synapse Code & Memory Graph, multi-provider AI, and automatic Restore Points."
        />
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content="EZdev — AI Code Workspace &amp; Synapse Graph" />
        <meta
          name="twitter:description"
          content="Build and understand code with AI in an isolated browser sandbox."
        />
        <link rel="manifest" href="/manifest.json" />
        <ScrollViewStyleReset />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              html, body, #root {
                background-color: #0F172A;
                color: #F1F5F9;
                overflow-x: hidden;
                max-width: 100vw;
              }
              :focus-visible {
                outline: 2px solid #3B82F6 !important;
                outline-offset: 2px !important;
              }
              @media (prefers-reduced-motion: reduce) {
                *, *::before, *::after {
                  animation-duration: 0.01ms !important;
                  animation-iteration-count: 1 !important;
                  transition-duration: 0.01ms !important;
                  scroll-behavior: auto !important;
                }
              }
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
