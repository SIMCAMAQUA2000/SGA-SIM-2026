// next.config.js

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'standalone',
  allowedDevOrigins: [
    'ais-dev-mhvud7kzay7qv75zy4weig-930424340475.us-east1.run.app',
    'ais-pre-mhvud7kzay7qv75zy4weig-930424340475.us-east1.run.app',
    '**.run.app',
    '**.aistudio.google.com',
    'aistudio.google.com',
    'localhost',
    '127.0.0.1',
  ],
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