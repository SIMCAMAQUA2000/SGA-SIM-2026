// app/page.tsx
'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    // Redireciona imediatamente o usuário da home ('/') para a página de login
    router.push('/login');
  }, [router]);

  // Mostra um "Carregando..." enquanto o redirecionamento ocorre
  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-100">
      Carregando...
    </div>
  );
}