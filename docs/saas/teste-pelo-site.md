# Teste grátis pelo seu site, sem cartão

O seu site tem um formulário, a pessoa preenche e a conta dela nasce na sua instalação, em teste
grátis e **sem pedir cartão**. Ela recebe um e-mail para criar a senha, entra e cai no assistente
que conecta o WhatsApp e monta o atendente. Quando o teste acaba, o sistema convida a assinar e,
sem pagamento, bloqueia.

Prefere pedir o cartão antes? É outro caminho: [Vender pelo seu site, antes do
cadastro](cobranca.md#vender-pelo-seu-site-antes-do-cadastro-polar).

## Antes de começar

- A [cobrança](cobranca.md) ligada, com um **plano padrão**: é nele que a conta nasce, com os dias de
  teste desse plano.
- O **e-mail da instalação** funcionando (`/admin`, Testar conexão). Sem ele a conta nasce, mas a
  pessoa não recebe o link; ela ainda entra por **Esqueci minha senha** quando o e-mail voltar.
- Um **teto de IA no teste grátis** no plano (abaixo). Sem cartão, qualquer pessoa testa às custas da
  sua chave de IA.
- Quem cuide do seu site: o formulário fala com o CRM **do servidor do site**, nunca do navegador.

## 1. Ligar a porta

Ela nasce desligada. No `.env` da instalação, defina `TENANT_PROVISIONING_SECRET` com 32 caracteres ou
mais (`openssl rand -hex 32`) e recrie o contêiner do app. O mesmo valor vai para o servidor do seu site,
como segredo. Quem o tem cria empresas na sua instalação: não o ponha no código da página nem o mande
por mensagem.

A porta funciona com o cadastro aberto ou em **só por convite**.

## 2. O pedido do site

```http
POST https://SEU-DOMINIO/api/v1/tenants/provision
Authorization: Bearer <TENANT_PROVISIONING_SECRET>
Content-Type: application/json

{
  "integration": "meu-site",
  "external_id": "595981000000",
  "organization_name": "Loja da Ana",
  "owner_name": "Ana Souza",
  "owner_email": "ana@exemplo.com",
  "access_email": true,
  "locale": "es",
  "timezone": "America/Bogota",
  "country": "CO",
  "business_type": "Loja de roupa",
  "owner_phone": "+573001234567",
  "client_ip": "203.0.113.7"
}
```

| Campo | O que saber |
|---|---|
| `integration` | O nome do seu formulário, sempre o mesmo. Letras minúsculas, números e hífen |
| `external_id` | O que identifica a pessoa. Com o número de WhatsApp aqui, cada número ganha **um** teste |
| `access_email` | `true` é o que faz a pessoa receber o link de criar a senha. Sem ele, a rota é a de integração entre sistemas e devolve uma chave de API |
| `access_link` | Opcional. `true` devolve em `access_link` o link de criar a senha, para o seu site mostrar um botão. Só na criação da conta, nunca numa repetição |
| `locale`, `timezone`, `country` | Opcionais. Com que idioma, fuso e moeda a empresa nasce |
| `business_type`, `owner_phone` | Opcionais: o ramo e o WhatsApp que a pessoa já escreveu no seu formulário. O assistente os mostra em vez de perguntar de novo (seção 5) |
| `client_ip` | Opcional, e recomendado: o IP de quem preencheu. Limita a 5 pedidos por hora |

| Resposta | O que mostrar |
|---|---|
| `201` | A conta nasceu. `trial_ends_at` diz até quando vai o teste; `access_email_sent: true`, que o e-mail saiu |
| `200` | Esse `external_id` já tinha conta (`replay: true`). O link foi mandado de novo, sempre para o e-mail **registrado**, nunca para o digitado agora |
| `409 owner_email_ja_tem_conta` | O e-mail já tem conta. Mostre o link de entrar e o de **Esqueci minha senha** |
| `409 plano_obrigatorio` | Falta o plano padrão |
| `429` | Pedidos demais desse IP |

Guarde os dados da pessoa **mesmo quando a conta não nasce**: é com eles que você a procura.

**O botão de entrar na hora.** Muita gente preenche o formulário e não abre o e-mail. Com `access_link`,
a página de obrigado mostra **Criar minha senha** e a pessoa segue ali mesmo. O preço: o e-mail foi só
digitado, e quem o errou entra numa conta ligada a um endereço que não é seu. O dono do endereço a
retoma por **Esqueci minha senha**, que troca a senha e encerra todas as sessões. Se isso não serve ao
seu caso, não peça `access_link`: a entrada fica só pelo link que chega na caixa da pessoa.

O link do primeiro acesso, no botão e no e-mail, vale 30 dias e deixa de funcionar quando a senha é
criada.

## 3. O teto de IA no teste

Em `/admin/cobranca`, aba **Planos**, o campo **Teto de IA no teste grátis (US$)** limita o gasto de IA
de quem está em teste **e ainda não assinou**. No teto, a IA para de responder e as mensagens continuam
chegando, como no teto do plano. Quem assina antes do fim passa na hora para o teto do plano. Vazio, o
teste usa o teto do plano inteiro.

Para escolher o número: clientes por dia × dias de teste × custo de IA por conversa. Com 30 por dia, 14
dias e US$ 0,03 por conversa, são US$ 12,60.

## 4. O que a pessoa vê no fim do teste

| Quando | O que acontece |
|---|---|
| Últimos 7 dias | Faixa no topo do sistema, para quem administra a empresa |
| 3 dias antes | E-mail, e um aviso que abre na tela uma vez por dia com **Ativar meu plano** |
| O teste acaba | Último aviso por e-mail. O aviso na tela passa a dizer que o teste acabou |
| Cerca de 48 h depois do último aviso | A empresa é suspensa: a IA cala, o acesso é bloqueado e a tela oferece só pagar. Os dados ficam guardados |
| Pagou | Volta na hora |

## 5. O primeiro uso, sem travar no telefone

Em teste grátis, o assistente mostra o atendente respondendo **antes** de pedir o WhatsApp. A ordem é:
empresa, treinar, conversar com ele na tela, conectar, funil e equipe. Fora do teste, o telefone segue logo
depois da empresa.

- **O que o seu formulário já perguntou não se pergunta de novo.** O primeiro passo mostra o nome, o ramo e o
  país, com um botão **Mudar**, e quem deixa a pergunta em branco segue com o ramo do cadastro. No passo do
  telefone, o número vem escrito. Os termos ela aceita ao continuar, com os links à vista.
- **Uma pergunta só.** A pessoa conta o que vende, e a IA escreve as instruções do atendente para ela ler e
  corrigir, com até três perguntas do ramo, todas opcionais. Usa o modelo e o teto de gasto da empresa em
  teste. O pedido proíbe inventar preço, horário ou endereço; sem IA, o passo segue com o texto de sempre.
- **Duas formas de conectar, com o mesmo destaque.** Com código QR serve o WhatsApp comum e leva uns 2
  minutos; no próprio celular, um código no lugar do QR. Com a API oficial da Meta, a pessoa entra com o
  Facebook da empresa e confirma: é a recomendada para o dia a dia. Dá para trocar depois.
- **Conectar não liga a IA.** Todo número nasce em modo de teste. No fim do assistente, e em Primeiros
  passos, a pessoa autoriza um celular para testar ou coloca o atendente para responder a todos.
- **WhatsApp de ajuda.** Em `/admin/cobranca`, aba **Régua**, escreva o seu número com o código do país. Ele
  aparece em todos os passos e nos e-mails de ajuda, com a mensagem já escrita: a empresa e o passo em que a
  pessoa parou. Vazio, não aparece.

## 6. Recuperar quem parou no meio

**Onde cada um parou.** Em `/admin/tenants`, a lista mostra o passo que falta, e a ficha da empresa abre com
**Onde o cliente parou**: o cadastro (com o que veio do formulário, nos campos que o funil do teste declara) e
cada passo do início com o que a pessoa preencheu nele.

**"Não me chegou o e-mail".** Abra a empresa em `/admin/tenants` e, em Membros, use:

| Botão | Para quem | O que faz |
|---|---|---|
| **Reenviar acesso por e-mail** | Quem nunca criou a senha (selo "Nunca entrou") | Manda de novo o link de criar a senha |
| **Copiar link de acesso** | Quem nunca criou a senha | Mostra o link para você mandar pelo WhatsApp. Mande só para a própria pessoa: quem abre entra na conta |
| **Enviar redefinição de senha** | Quem já tem senha | Manda a redefinição ao e-mail da pessoa. O link nunca aparece para você |

Os mesmos botões estão na ficha da pessoa, em `/admin/users`. São no máximo 5 e-mails por hora para cada uma, e
cada envio fica no registro de auditoria.

Em `/admin/cobranca`, aba **Régua**, o cartão **Quem parou no meio do teste grátis** tem três ajudas.
As três nascem desligadas.

**E-mails de ajuda.** Um e-mail com o passo que falta, no máximo um por dia, das 9 às 19 h da empresa:

| A pessoa | Quando | O botão leva a |
|---|---|---|
| Não entrou | 1 dia depois do cadastro, e de novo no 3º dia | Criar a senha |
| Entrou e não conectou o WhatsApp | No dia seguinte | O passo em que ela parou |
| Conectou e o atendente não responde | No dia seguinte | Primeiros passos |

Param quando o atendente está no ar e nos 3 últimos dias, em que o aviso é o da régua.

**O funil que acompanha cada teste.** Escolha um funil da **sua** empresa e o negócio de cada pessoa anda
sozinho, de hora em hora. Para isso:

- o formulário cria o negócio nesse funil com o campo `conta_id` (ou `cuenta_id`): é o `organization_id`
  que a rota acima devolveu;
- as etapas são achadas pelo identificador: `entrou` (ou `entro`), `whatsapp_conectado`, `atendendo` (ou
  `atendiendo`) e `acabando` (ou `por_vencer`). A que não existir é pulada;
- quem assina vai para a etapa de ganho; quem é suspenso ou cancela, para a de perda.

O negócio só anda para a frente: o que você mover à mão continua onde está. O sistema também preenche os
campos que o funil declarar: `passo_que_falta` (ou `paso_que_falta`), `teste_ate` (ou `prueba_hasta`) e
`teste_ampliado_em` (ou `prueba_ampliada_em`), que servem às suas mensagens automáticas.

**Dias a mais para quem não conectou.** Quem chega às últimas 24 horas do teste sem ter conectado o WhatsApp
ganha os dias que você escrever, uma vez só, e recebe um e-mail avisando (se os e-mails de ajuda estiverem
ligados). Quem já deixou o cartão fica de fora: a data da cobrança é do provedor.

## Para não ser surpresa

- **Teste sem cartão atrai mais gente e converte menos.** Acompanhe no funil quem chega a conectar o
  WhatsApp: é ali que a maioria para, e uma mensagem sua no primeiro dia faz diferença.
- **Uma pessoa com dois números e dois e-mails ganha dois testes.** O teto de IA é o que limita o
  prejuízo.
