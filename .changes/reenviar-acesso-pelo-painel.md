---
impacto: capacidade_nova
secao: adicionado
titulo: Saber onde cada cliente novo parou e reenviar o acesso, direto na ficha da empresa
---

Em Tenants, a empresa que ainda está começando mostra o passo que falta, e a ficha dela abre com **Onde o cliente parou**: cada passo feito, pulado ou pendente, o último acesso e o que a pessoa preencheu.
Em Membros, e também na ficha do usuário, dá para mandar de novo o e-mail de acesso.
Quem nunca criou a senha aparece com o selo "Nunca entrou" e tem também **Copiar link de acesso**, para mandar pelo WhatsApp quando o e-mail não é visto.
O link vale 30 dias e deixa de funcionar quando a senha é criada. Quem já tem senha recebe só a redefinição, no próprio e-mail.
Um modelo de WhatsApp aprovado com o botão `<endereço da instalação>/entrar/{{1}}` leva cada pessoa a criar a senha dela: o fluxo de mensagens preenche o link sozinho e pula quem já entrou.
O funil dos testes que tiver o campo `passo_que_falta` recebe nele o passo em que a pessoa parou.
No fim do assistente de início, "Começar a usar" passou para cima das explicações, e no teste grátis ele leva a Primeiros passos.
Crédito: @jmpo.
