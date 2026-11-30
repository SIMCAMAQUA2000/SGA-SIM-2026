// next.config.js

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'standalone',
  images: {
    remotePatterns: [
      // Domínio do Brasão de Camaquã
      {
        protocol: 'https',
        hostname: 'www.consorciocentrosul.com',
      },
      // Domínio do Brasão do SIM (Google Drive)
      {
        protocol: 'https',
        hostname: 'drive.google.com',
      },
      // Domínios antigos (podemos manter por segurança)
      {
        protocol: 'https',
        hostname: 'upload.wikimedia.org',
      },
      {
        protocol: 'https',
        hostname: 'www.santoantoniodapatrulha.rs.gov.br',
      },
    ],
  },
};

export default nextConfig;