# SB Engenharia

Sistema de gestão de obras públicas, contratos, empenhos, notas fiscais, ordens de
serviço, fiscalização, orçamento e medições, com isolamento por organização e acesso
restrito para empresas contratadas.

## Arquitetura

Uma aplicação Next.js serve a interface e a API. As regras de negócio permanecem
no pacote `backend`, compartilhadas no servidor, sem processo ou API externa.

```text
frontend/app/          Páginas, layouts e Route Handlers nativos do Next
frontend/server/       Leitura de requisições e entrada dos endpoints
frontend/src/          Componentes, telas, estado e navegação da aplicação
backend/src/domain/    Entidades, políticas, cálculos e validações
backend/src/application/ Casos de uso
backend/src/infrastructure/ Prisma, criptografia e PDFs
backend/src/http/      Controllers e contratos de transporte independentes de framework
backend/prisma/        Schema PostgreSQL e migrações manuais existentes
scripts/               Geração, verificação de pacote e testes de integração
```

Stack: Next.js 16, React 19, TypeScript, Tailwind CSS 4, Zustand, Leaflet, Prisma 7
e PostgreSQL. Autenticação por JWT em cookie HttpOnly. PDFs usam Puppeteer Core
com Chromium empacotado para serverless e fontes incorporadas no build.

## Desenvolvimento

Requer Node.js 22.12 ou superior e npm. A instalação e os comandos são executados
na raiz do repositório.

1. Instalar as dependências com `npm ci`.
2. Criar `frontend/.env.local` a partir de `frontend/.env.example`, com
   `DATABASE_URL` e `JWT_SECRET`.
3. Executar `npm run dev` e abrir `http://localhost:3000`.

O comando de desenvolvimento gera automaticamente o cliente Prisma e incorpora
as fontes. Essa geração não conecta nem altera o banco. Para PDFs locais, definir
`PUPPETEER_EXECUTABLE_PATH` com o caminho de um Chrome instalado.

```sh
npm run build       # Build de produção e limite de tamanho das funções
npm start           # Executar o build
npm run typecheck   # Tipos dos dois pacotes e das rotas Next
npm test            # Testes de domínio, transporte e integração opcional
npm run test:next   # Integração do build com PostgreSQL local descartável
npm run test:serverless # Amazon Linux/Node 22, Chromium, PDFs e navegador
```

Para os testes locais com banco, `NEXT_TEST_DATABASE_URL` configura a suíte Next e
`FISCALIZACAO_TEST_DATABASE_URL` habilita a integração de fiscalização. Ambas devem
apontar para um PostgreSQL local de testes. As suítes criam e removem seus próprios
bancos. `NEXT_TEST_PDF=1` inclui os PDFs no teste local.

`test:serverless` requer Docker com engine Linux; ele usa um PostgreSQL isolado,
filesystem somente leitura, `/tmp` temporário executável e limite de 2 GB. Os
relatórios, screenshots e PDFs ficam em `output/serverless-tests/`.

## Hospedagem

O destino é a Vercel com Root Directory `frontend` e acesso aos arquivos externos
ao diretório habilitado. As chamadas `/api` são atendidas pelo próprio Next. O
PostgreSQL permanece no Supabase, usando o Transaction Pooler para a aplicação
serverless. Não expor `DATABASE_URL` nem `JWT_SECRET` como `NEXT_PUBLIC_*`.

Consulte o [guia da migração](docs/migracao-nextjs.md) para os testes executados,
configuração do preview, publicação e retirada da VPS.

## Regras de manutenção

- Preservar a checagem de organização e empresa em cada operação no servidor.
- Valores monetários são persistidos em centavos e apresentados pela API em reais.
- Quantidades de orçamento e medição usam cinco casas decimais internamente.
- Preservar transações e gatilhos de integridade; `prisma db push` sozinho não
  instala os gatilhos das migrações manuais.
- Não executar alterações SQL em produção durante o build ou a instalação.
- Mudanças nos endpoints de domínio devem ser refletidas no App Router com
  `npm run generate:routes` e verificadas pelos testes.

Licença: [ISC](LICENSE).
