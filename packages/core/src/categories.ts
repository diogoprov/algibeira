// Categorias do orçamento, nos grupos do método Cerbasi. Esta é a lista de quem começa do zero; a de cada banco fica na
// tabela category (packages/store), e lá o usuário muda tudo.

export type CategoryKind = "income" | "expense" | "investBalance" | "investContribution";

// Rótulos da UI (PT-BR), num só lugar para CLI e web. A ordem de KIND_LABEL é a ordem de exibição.
export const KIND_LABEL: Record<CategoryKind, string> = {
  income: "Receitas",
  expense: "Despesas",
  investContribution: "Aplicações",
  investBalance: "Saldos de investimento",
};
export const KINDS = Object.keys(KIND_LABEL) as CategoryKind[];
export const MONTH_ABBR = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
export const MONTH_NAME = [
  "janeiro", "fevereiro", "março", "abril", "maio", "junho",
  "julho", "agosto", "setembro", "outubro", "novembro", "dezembro",
];

// Uso da categoria no resumo para o IR, com o rótulo da tela Ajustes.
export const TAX_LABEL = {
  income: {
    salary: "Salário", perdiem: "Salário com diárias", thirteenth: "13º salário", yield: "Rendimento de aplicação",
    refund: "Restituição de imposto", loan: "Empréstimo recebido",
  },
  expense: { health: "Saúde", education: "Educação", car: "Compra do carro" },
} as const;
export type IncomeTax = keyof typeof TAX_LABEL.income;
export type TaxUse = IncomeTax | keyof typeof TAX_LABEL.expense;

// Regras que o usuário escolhe em Ajustes. Em receita, só `tax` vale.
export interface CategoryRules {
  readonly fixed: boolean; // custo fixo: entra na Liberdade financeira e nas metas
  readonly cuttable: boolean; // pode receber sugestão de corte
  readonly tax: TaxUse | null;
}

export interface Category extends CategoryRules {
  readonly id: string;
  readonly kind: CategoryKind;
  readonly group: string;
  readonly name: string;
  readonly origin: "app" | "user";
  readonly hidden?: boolean; // fora das listas de escolha; os valores continuam contando
  // Só em conta de investimento (investBalance):
  readonly locked?: boolean; // não dá para resgatar agora
  readonly goals?: Readonly<Record<string, string>>; // meta de cada ano: juro real acima do IPCA, em % ao ano
}

const TAX_BY_NAME: Record<string, TaxUse> = {
  "income/Salário": "salary", "income/Férias": "salary", "income/13º Salário": "thirteenth", "income/Rendimentos": "yield",
  "income/Restituição IRPF": "refund", "income/Empréstimos recebidos": "loan",
  // Remédio de farmácia, óculos e curso livre não entram na dedução.
  "expense/Plano de Saúde": "health", "expense/Médicos/Terapeutas": "health", "expense/Dentista": "health", "expense/Escola/Faculdade": "education",
  "expense/Entrada do carro": "car", "expense/Financiamento do carro": "car",
};
// Despesas fora do grupo Variáveis que não se repetem todo mês.
const NOT_FIXED = ["Manutenção do carro", "Entrada do carro", "Devolução de empréstimos"];

// Regras com que a categoria nasce, pelo nome original. Depois disso, vale o que está no banco.
export function defaultRules(kind: CategoryKind, group: string, name: string): CategoryRules {
  const expense = kind === "expense";
  return {
    fixed: expense && group !== "Variáveis" && !NOT_FIXED.includes(name),
    // Saúde, escola e seguros não são escolha do mês.
    cuttable: expense && group !== "Saúde" && name !== "Escola/Faculdade" && !/seguro/i.test(name),
    tax: TAX_BY_NAME[`${kind}/${name}`] ?? null,
  };
}

function category(kind: CategoryKind, group: string, name: string): Category {
  return { id: `${kind}/${group}/${name}`, kind, group, name, origin: "app", ...defaultRules(kind, group, name) };
}

// O id que nasceu com o app diz tipo, grupo e nome originais. null para o criado pelo usuário, que não diz.
export function categoryFromId(id: string): Category | null {
  const [, kind, group, name] = /^([^/]+)\/([^/]+)\/(.+)$/.exec(id) ?? [];
  return kindOf(id) === undefined || group === "custom" ? null : category(kind as CategoryKind, group!, name!);
}

const INCOME: Record<string, string[]> = {
  "Receita Fixa": ["Salário", "Auxílio alimentação", "Extras"],
  "Receita Variável": [
    "13º Salário", "Férias", "Restituição IRPF",
    "Rendimentos", // rendimento automático da conta e cashback, lidos dos extratos
    "Empréstimos recebidos", // entra no mês; as parcelas saem como despesa quando pagas
  ],
};
const EXPENSE: Record<string, string[]> = {
  "Habitação": ["Aluguel", "Condomínio", "Energia", "Água", "Gás", "Celulares", "Internet", "Supermercado", "Hortifruti", "Seguro Apto", "Padaria"],
  "Saúde": ["Plano de Saúde", "Médicos/Terapeutas", "Medicamentos", "Óculos", "Dentista"],
  "Transporte": [
    "Combustível", "Uber/Táxi", "Financiamento do carro", "Seguro do carro", "IPVA + Seguro Obrigatório + Licenciamento", "Estacionamentos",
    "Revisão anual do carro", "Multas", "Manutenção do carro", "Entrada do carro",
  ],
  "Despesas Pessoais": ["Cosméticos", "Cabeleireiro", "Vestuário", "Academia", "Outros", "Esportes"],
  "Educação": ["Escola/Faculdade", "Cursos", "Material Escolar", "Almoço Escola"],
  "Lazer": [
    "Restaurantes", "Livraria/Jornais", "Streaming", "Passagens", "Cafés, bares e boates", "Cinema", "Hospedagem", "Passeios", "Transporte na viagem", "Loterias",
  ],
  "Outras Fixas": ["Software e IA", "Doações", "Devolução de empréstimos", "Imposto de Renda (ajuste anual)"],
  "Variáveis": ["Seguro de Vida", "Manutenção/Reparos", "Presentes do Mês"],
};
const build = (kind: CategoryKind, groups: Record<string, string[]>) => Object.entries(groups).flatMap(([group, names]) => names.map((n) => category(kind, group, n)));
export const CATEGORIES: readonly Category[] = [...build("income", INCOME), ...build("expense", EXPENSE)];

// Contas de investimento com o nome que os extratos usam. Só entram no banco quando o usuário cria ou importa uma.
export const ACCOUNT_GROUP = "Investimentos";
export const FILE_ACCOUNTS: readonly string[] = ["Inter", "XP", "Global XP", "FUNPRESP"];
export const ACCOUNT_CATEGORIES: readonly Category[] = [
  ...build("investBalance", { [ACCOUNT_GROUP]: [...FILE_ACCOUNTS] }), // saldo de fim de mês
  ...build("investContribution", { [ACCOUNT_GROUP]: [...FILE_ACCOUNTS] }), // aplicação (aporte líquido) do mês
];

const BUILT_IN = [...CATEGORIES, ...ACCOUNT_CATEGORIES];
const BY_ID = new Map(BUILT_IN.map((c) => [c.id, c]));

// O tipo está no começo do id e nunca muda: vale também para categoria criada pelo usuário.
export function kindOf(id: string): CategoryKind | undefined {
  return KINDS.find((k) => id.startsWith(`${k}/`));
}

// Só as que vêm com o app, com o nome original.
export function categoryById(id: string): Category | undefined {
  return BY_ID.get(id);
}

// Busca entre as que vêm com o app, pelo nome original: renomear não atrapalha as importações. Erro se ambíguo, para nunca escolher em silêncio.
export function findCategory(kind: CategoryKind, name: string, group?: string): Category {
  const hits = BUILT_IN.filter(
    (c) => c.kind === kind && c.name === name && (group === undefined || c.group === group),
  );
  if (hits.length !== 1) {
    throw new Error(`Categoria ${hits.length === 0 ? "inexistente" : "ambígua"}: ${kind}/${name}`);
  }
  return hits[0]!;
}
