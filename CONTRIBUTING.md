# Como contribuir

*Issues in English are welcome.*

## Antes de escrever código

1. [Abra uma issue](https://github.com/diogoprov/algibeira/issues) e conte o erro ou a ideia. Assim combinamos o caminho antes de você gastar tempo.
2. Depois, envie um pull request (PR) pequeno, que trate só do assunto da issue.

Achou uma falha de segurança? Não abra uma issue: siga o [SECURITY.md](SECURITY.md).

**Nunca envie dados financeiros reais**, nem em issue, nem em PR, nem em teste. Use valores inventados.

## O que o PR precisa ter

Estes três comandos precisam passar. O GitHub roda os mesmos em cada PR, no Linux e no Windows:

```bash
npm run build
npm run lint
npm test
```

- **Teste junto:** todo leitor de arquivo, cálculo ou função nova vem com um teste, com dados fictícios.
- **Dinheiro exato:** use `Decimal` (decimal.js) ou centavos inteiros, com a moeda explícita. Nunca `number` para um valor.
- **Formato de banco não se adivinha:** para um leitor novo, peça na issue um arquivo de exemplo anonimizado.
- **Só o necessário:** não mude código fora do assunto do PR.
- **Idioma:** telas em português; código e commits em inglês.

O FinApp só acompanha: não aceita função que pague, transfira ou invista, nem que peça senha de banco.

O [README](README.md#desenvolver) mostra como rodar o projeto e o que há em cada pasta.
