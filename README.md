This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Configuração de Variáveis de Ambiente (Supabase)

Este projeto utiliza o Supabase como backend. Para rodar localmente e para que o build prerenderize páginas que dependem do Supabase, você precisa definir as variáveis de ambiente abaixo.

1. Copie o arquivo de exemplo e preencha com suas chaves reais (não comite `.env.local`):

```bash
cp .env.example .env.local
# então edite .env.local e preencha os valores
```

2. Variáveis necessárias (preenchidas em `.env.local`):

- `NEXT_PUBLIC_SUPABASE_URL` — URL pública do seu projeto Supabase (ex: `https://xxxx.supabase.co`)
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — chave ANON pública do Supabase (não confundir com service_role)

## Parâmetros padrão (Água)

Este projeto pode usar uma tabela Supabase chamada `parametros_padrao` para armazenar parâmetros padrão para diferentes tipos de amostras (por ex. `AGUA`).

SQL de exemplo para criar a tabela (execute no SQL editor do Supabase):

```sql
create table if not exists parametros_padrao (
	id bigserial primary key,
	tipo_analise text not null,
	parametros jsonb not null,
	created_at timestamptz default now()
);

-- índice único para permitir upsert por 'tipo_analise'
create unique index if not exists parametros_padrao_tipo_idx on parametros_padrao(tipo_analise);
```

Depois de criar a tabela, acesse a página de gerenciamento (rota `/produtos/GerenciadorParametrosAgua`) para configurar os parâmetros padrão para `AGUA`.

3. Rodando em desenvolvimento:

```bash
npm run dev
```

4. Para gerar o build de produção localmente (requer as variáveis acima):

```bash
npm run build
```

Se você não tiver chaves do Supabase e quiser apenas executar a interface sem backend, me avise que eu posso adicionar um mock temporário para desenvolvimento local.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
