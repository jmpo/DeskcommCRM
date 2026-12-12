---
impacto: nada_mudou
secao: alterado
titulo: A entrada do número oficial pelo provedor associado aprende a ler a API v2, em modo de comparação
---
O aviso de mensagens recebidas (webhook) do provedor associado era o último pedaço do número oficial preso à API v1, que perde o suporte em 07/03/2027. O provedor não converte um webhook antigo: é preciso criar outro, que assina de outro jeito e manda outro formato. A entrada agora confere as duas assinaturas e traduz o formato novo para o que a ingestão já entende. Para trocar sem arriscar mensagem de cliente, o webhook novo nasce como CANDIDATO ao lado do antigo: o que chega por ele é conferido e guardado no arquivo de webhooks, mas não entra na conversa — quem processa continua sendo o antigo — até a comparação entre os dois mostrar que nada se perde na tradução. Nada muda para quem usa enquanto ninguém criar o candidato. Crédito: @jmpo.
