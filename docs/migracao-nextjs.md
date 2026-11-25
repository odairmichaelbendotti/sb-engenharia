# Migração para Next.js

Branch: `task/migrate-nextjs-fullstack`.

## Implementação

O frontend e a API agora rodam no Next.js. Foram migradas 79 operações de negócio
em 76 caminhos; o health check nativo completa os 77 caminhos da API. Cada caminho
tem um `route.ts` com runtime Node.js e resposta sem cache compartilhado.

Express, React Router, Vite, a ponte Pages API, o servidor independente e a
configuração de deploy por PM2 foram retirados. A pasta `backend` permanece como
pacote interno de domínio, aplicação e infraestrutura, sem porta própria.

As telas têm rotas e layout no App Router, incluindo URLs profundas de orçamento,
medição e organização. Os componentes que precisam do navegador são carregados
no cliente. As primitivas de navegação usam `next/link` e `next/navigation`; o aviso
de alterações não salvas cobre links, navegação programática, voltar e fechar a aba.
A vitrine `/design-system` continua disponível apenas no desenvolvimento.

Os componentes das telas ficam em `frontend/src/screens`. O nome `src/pages`
é reservado ao Pages Router e conflita com o App Router em `frontend/app` em
um checkout limpo. A validação de publicação deve usar os arquivos do Git,
sem depender de pastas vazias que só existem na máquina de desenvolvimento.

O transporte HTTP utiliza `Request`/`Response` nativos na fronteira do Next e
contratos internos para reaproveitar os controllers. Ele aguarda os guards e os
controllers assíncronos, limita o JSON recebido, rejeita origens incompatíveis nas
escritas e preserva os contratos da API. O cookie de sessão é HttpOnly, Secure em
produção e SameSite=Lax; o logout remove o cookie com os mesmos atributos. O
perfil e a aprovação são consultados no banco a cada operação autenticada.

Uma falha de numeração concorrente foi reproduzida e corrigida: a criação da OS
agora trava a linha da organização dentro da mesma transação antes de reservar a
sequência. A consulta do próximo número continua sem reservar a sequência.

## Banco e PDFs

O schema do banco e as migrações de negócio foram preservados. O Prisma usa um
pool de até cinco conexões por instância e reutiliza a instância no hot reload.
Produção deve usar o pooler transacional do Supabase. A geração do cliente não
precisa de credenciais e não acessa o banco.

Puppeteer Core 24.43.1 e Chromium 148.0.0 estão fixados em versões compatíveis.
Na Vercel, o Chromium e suas bibliotecas são extraídos em `/tmp`. Não há download
de navegador durante instalação ou atendimento de uma requisição. Fontes Source
Serif 4 e Inter são incorporadas no build, junto com o brasão já embutido no
template. O HTML do PDF continua bloqueado para requisições externas.

Para PDFs locais, informar `PUPPETEER_EXECUTABLE_PATH`. Para testar o caminho
serverless em Linux, o ambiente precisa ser compatível com AL2023; a suíte Docker
reproduz isso com `VERCEL=1`. Não ativar essa opção em Windows.

`scripts/check-function-size.mjs` verifica os arquivos efetivamente rastreados
pelo Next e impede pacotes de API a partir de 240 MiB. A incorporação das fontes
reduziu o maior pacote local de aproximadamente 618 MiB para 145 MiB.

## Validação

- Build de produção e TypeScript dos dois pacotes.
- 143 testes, incluindo a integração de fiscalização em PostgreSQL real de teste.
- Suíte HTTP do Next: todos os endpoints protegidos, sete perfis, aprovação,
  cookies/JWT, atualização de permissões, isolamento de organizações e empresas,
  numeração concorrente, orçamento, emissão, contestação e ciência da OS.
- Medições: criação, restrição de rascunho, fechamento, gatilhos de imutabilidade,
  reabertura e exclusão.
- Notas fiscais: valor derivado da medição, edição e exclusão, saldo do empenho,
  total executado da obra e bloqueio de reabertura enquanto existe uma nota.
- PDFs de OS e medição gerados em Windows e Amazon Linux, com verificação de
  conteúdo, tamanho, paginação e renderização. OS em A4 retrato e boletim em A4
  paisagem.
- Navegador Chromium no container: login, links, cancelar/confirmar saída sem
  salvar, voltar, F5, mapa e layout mobile. Evidências em `output/serverless-tests/`.
- CI em `.github/workflows/ci.yml` executa aplicação, integração e o teste Docker,
  guardando os artefatos de verificação. A execução remota depende do envio da branch.

Resultado da suíte final em Amazon Linux: 160 requisições, sete perfis verificados
também no navegador, aproximadamente 36 segundos de execução e pico de 1,2 GiB
no container limitado a 2 GiB. O maior pacote rastreado no Linux ficou em 79 MiB.
Os PDFs de teste ficaram abaixo de 203 kB para OS e 118 kB para medição, dentro do
limite de resposta verificado pela suíte. O relatório exato fica em
`output/serverless-tests/result.json`.

Para repetir a inspeção visual dos documentos, instalar PyMuPDF em um ambiente
Python de desenvolvimento e executar `python scripts/render-test-pdfs.py`.

Os testes não alteram o Supabase de produção. As suítes com banco criam bases
descartáveis e aplicam os gatilhos existentes para validar a integridade real.

## Executar

Na raiz, `npm ci` instala os dois pacotes. Configurar `frontend/.env.local` com o
exemplo fornecido e executar `npm run dev`. `npm run build` gera cliente e fontes,
compila a aplicação e verifica o tamanho dos pacotes.

Para testar sem Docker, definir a conexão administrativa local em
`NEXT_TEST_DATABASE_URL` e executar `npm run test:next`. Para incluir PDFs locais,
definir `NEXT_TEST_PDF=1` e o caminho do Chrome. Para a suíte de fiscalização,
definir `FISCALIZACAO_TEST_DATABASE_URL` e executar `npm test`.

Com Docker Linux disponível, `npm run test:serverless` realiza a validação em
Amazon Linux/Node 22 com 2 GB e filesystem somente leitura. O banco roda isolado,
sem porta publicada no host. Ao terminar, os containers são parados; podem ser
removidos com `docker compose -f compose.serverless.yml down`.

## Preview e produção

A implementação e os testes locais não publicam automaticamente a aplicação.
Ainda é necessário vincular/autenticar o projeto da Vercel e disponibilizar um
banco de teste para validar o preview hospedado. Não houve troca de produção nem
parada da VPS durante esta implementação.

1. Vincular o projeto existente na Vercel, com Root Directory `frontend` e acesso
   a arquivos fora do diretório habilitado. Usar o framework Next.js e remover
   overrides antigos de Vite/dist no painel; `frontend/vercel.json` já declara
   instalação, build e saída `.next`.
2. Configurar `DATABASE_URL` do banco de teste e um `JWT_SECRET` exclusivo no
   ambiente Preview. O banco deve ter o schema atual e os gatilhos das migrações
   manuais. Não usar dados nem credenciais de produção para popular o preview.
3. Publicar a branch como preview e repetir os sete perfis, documentos e fluxos.
   Verificar o deployment com `npm run verify:deployment -- <url> <commit>`.
4. Configurar o ambiente Production com o pooler do banco existente e o segredo
   JWT atual para preservar as sessões. Conferir compatibilidade do schema e dos
   gatilhos antes da troca; a migração de framework não exige uma mudança de schema.
5. Publicar/promover o deployment validado e repetir health, autenticação, PDF e
   operações de negócio no domínio oficial.
6. Confirmar que o domínio oficial atende `/api` pelo Next e que não há consumidores
   da API antiga. Só então parar o processo da API na VPS. Preservar a versão antiga
   e os dados necessários para rollback durante a observação.

O último item deve ser executado com o host e o acesso de operação confirmados,
após o preview e o domínio oficial estarem verificados. Não cancelar o contrato da
VPS nem remover o servidor, seus arquivos ou backups como parte dessa parada.
