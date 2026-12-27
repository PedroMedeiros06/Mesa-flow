// Marmitaria Panela de Casa: comida caseira no almoço, sem mesas, quase tudo entrega e retirada.
// Serve para testar o que o Bistrô não testa: prato do dia que muda, porções contadas, tamanhos,
// escolha de proteína e acompanhamentos, e kit para a semana.

// nome: [unidade, saldo de hoje, mínimo]. O que é feito em panela conta por porção: acabou a porção, esgota o prato.
const ingredientes = {
  "Virado à paulista (porção)": ["un", 0, 0], "Bife à rolê (porção)": ["un", 0, 0], "Feijoada (porção)": ["un", 24, 5],
  "Macarronada (porção)": ["un", 0, 0], "Peixe à milanesa (porção)": ["un", 18, 5],
  "Frango grelhado (porção)": ["un", 35, 10], "Carne de panela (porção)": ["un", 22, 8], "Estrogonofe (porção)": ["un", 4, 8],
  "Parmegiana (porção)": ["un", 14, 6], "Lasanha (porção)": ["un", 0, 4], "Omelete (porção)": ["un", 20, 5],
  Arroz: ["kg", 12, 4], Feijão: ["kg", 8, 3], Salada: ["kg", 3, 1], "Batata frita": ["kg", 5, 2], Farofa: ["kg", 2.5, 1], Legumes: ["kg", 4, 1.5],
  "Embalagem de marmita": ["un", 140, 60], "Garrafa de suco": ["un", 30, 12], "Lata de refrigerante": ["un", 72, 24], "Água mineral": ["un", 48, 24],
  "Pudim (fatia)": ["un", 12, 4],
};


// O mesmo sabor pode repetir: 2 de frango e 3 de carne.
const SABORES = (n) => ["Sabor", n, n, [
  ["Frango grelhado", 0, "Frango grelhado (porção)", 1], ["Carne de panela", 0, "Carne de panela (porção)", 1],
  ["Estrogonofe de frango", 0, "Estrogonofe (porção)", 1], ["Omelete com legumes", 0, "Omelete (porção)", 1],
], true];
// A grande leva mais arroz e feijão e uma porção e meia do prato.
const ARROZ = { por: [0.2, 0.3] };
const PORCAO = { por: [1, 1.5] };
const BASE = { "Embalagem de marmita": 1, Arroz: ARROZ, Feijão: { por: [0.12, 0.18], tirar: true }, Salada: [0.05, true] };
const casa = (preco, promo = null) => ({
  tamanhos: [["Normal", preco, promo], ["Grande", preco + 700]],
  addons: [["Ovo frito", 250], ["Farofa", 300, "Farofa", 0.05], ["Batata frita", [600, 800], "Batata frita", [0.15, 0.2]]],
});

// Um produto por dia da semana (domingo a sábado). Só o de hoje aparece. Domingo não abre; as vendas de exemplo usam o de sábado.
const DO_DIA = [null, "Virado à paulista", "Bife à rolê", "Feijoada completa", "Macarronada com frango", "Peixe à milanesa", "Feijoada completa"];
const semanaDeHoje = () => new Date(new Date().toLocaleString("en-US", { timeZone: "America/Sao_Paulo" })).getDay();
const pratoDoDia = (semana) => DO_DIA[semana] ?? DO_DIA[6];

const cardapio = {
  "Prato do dia": [
    ["Virado à paulista", "Tutu, bisteca, couve, ovo e banana à milanesa. 700 g.", 0, { "Embalagem de marmita": 1, "Virado à paulista (porção)": PORCAO, Arroz: ARROZ }, casa(2490)],
    ["Bife à rolê", "Bife recheado com cenoura e bacon, purê e arroz. 700 g.", 0, { "Embalagem de marmita": 1, "Bife à rolê (porção)": PORCAO, Arroz: ARROZ }, casa(2490)],
    ["Feijoada completa", "Com arroz, couve, farofa e laranja. 800 g.", 0, { "Embalagem de marmita": 1, "Feijoada (porção)": PORCAO, Arroz: ARROZ, Farofa: [0.05, true] }, casa(2990)],
    ["Macarronada com frango", "Espaguete ao sugo com frango assado. 700 g.", 0, { "Embalagem de marmita": 1, "Macarronada (porção)": PORCAO }, casa(2290)],
    ["Peixe à milanesa", "Filé empanado, arroz, purê e salada. 700 g.", 0, { "Embalagem de marmita": 1, "Peixe à milanesa (porção)": PORCAO, Arroz: ARROZ, Salada: [0.05, true] }, casa(2690)],
  ],
  Marmitas: [
    ["Frango grelhado", "Filé de frango, arroz, feijão e salada. 600 g.", 0, { ...BASE, "Frango grelhado (porção)": PORCAO }, casa(2190, 1990)],
    ["Carne de panela", "Carne macia com batata e cenoura, arroz e feijão. 600 g.", 0, { ...BASE, "Carne de panela (porção)": PORCAO }, casa(2490)],
    ["Estrogonofe de frango", "Com arroz e batata palha. 600 g.", 0, { "Embalagem de marmita": 1, "Estrogonofe (porção)": PORCAO, Arroz: ARROZ }, casa(2390)],
    ["Parmegiana de frango", "Molho de tomate e muçarela, arroz e batata frita. 700 g.", 0, { "Embalagem de marmita": 1, "Parmegiana (porção)": PORCAO, Arroz: ARROZ, "Batata frita": 0.1 }, casa(2890)],
    // Zerada: mostra o prato esgotado no meio do almoço.
    ["Lasanha à bolonhesa", "Fatia de 400 g, com salada à parte.", 2690, { "Embalagem de marmita": 1, "Lasanha (porção)": 1, Salada: [0.05, true] }, {}],
    ["Omelete com legumes", "Vegetariana: três ovos, legumes, arroz integral e salada. 500 g.", 1990, { "Embalagem de marmita": 1, "Omelete (porção)": 1, Legumes: [0.08, true], Salada: [0.05, true] }, {}],
  ],
  "Monte a sua": [
    ["Monte a sua marmita", "Você escolhe a proteína e os acompanhamentos. Vai com arroz e feijão. 600 g.", 0, { "Embalagem de marmita": 1, Arroz: ARROZ, Feijão: { por: [0.12, 0.18], tirar: true } },
      { tamanhos: [["Normal", 2290], ["Grande", 2990]], grupos: [
        ["Proteína", 1, 1, [
          ["Frango grelhado", 0, "Frango grelhado (porção)", 1], ["Carne de panela", 200, "Carne de panela (porção)", 1],
          ["Omelete", 0, "Omelete (porção)", 1], ["Lasanha", 300, "Lasanha (porção)", 1],
        ]],
        ["Acompanhamento", 2, 2, [["Salada", 0, "Salada", 0.05], ["Legumes", 0, "Legumes", 0.08], ["Farofa", 0, "Farofa", 0.05], ["Batata frita", 200, "Batata frita", 0.1]]],
      ] }],
  ],
  "Kits da semana": [
    ["Kit 5 marmitas congeladas", "Escolha os sabores, pode repetir. Duram 30 dias no freezer.", 9990, { "Embalagem de marmita": 5 }, { promo: 9490, grupos: [SABORES(5)] }],
    ["Kit fit 10 marmitas", "Frango, legumes e arroz integral, 350 g cada. Congeladas.", 18990, { "Embalagem de marmita": 10 }, {}],
  ],
  Bebidas: [
    ["Suco de laranja", "Natural, 300 ml.", 890, { "Garrafa de suco": 1 }],
    ["Refrigerante", "Cola, guaraná ou laranja. 350 ml.", 650, { "Lata de refrigerante": 1 }],
    ["Água mineral", "Com ou sem gás. 500 ml.", 400, { "Água mineral": 1 }],
  ],
  Sobremesas: [["Pudim de leite", "Fatia com calda de caramelo.", 890, { "Pudim (fatia)": 1 }]],
};

const entrega = [
  [300, ["Tatuapé", "Vila Gomes Cardim"]],
  [600, ["Belém", "Mooca", "Vila Formosa"]],
  [900, ["Penha", "Vila Prudente"]],
];

const clientes = ["Patrícia", "Sérgio", "Débora", "Anderson", "Tatiane", "Roberto", "Luciana", "Gustavo", "Vanessa", "Eduardo"];

function combos(semana) {
  const dia = pratoDoDia(semana);
  return [
    [[dia, 1]], [[dia, 1], ["Refrigerante", 1]], [[dia, 2]], [[dia, 1], ["Suco de laranja", 1]],
    [["Frango grelhado", 1]], [["Frango grelhado", 2], ["Suco de laranja", 1]], [["Carne de panela", 1], ["Refrigerante", 1]],
    [["Estrogonofe de frango", 1], ["Pudim de leite", 1]], [["Parmegiana de frango", 1]], [["Omelete com legumes", 1], ["Água mineral", 1]],
    [["Frango grelhado", 4], ["Carne de panela", 3]], [["Kit 5 marmitas congeladas", 1]],
  ];
}

/** O meio do almoço: balcão, retirada, entregas na fila e na rua, e o prato do dia trocado. */
async function agora({ api, ing, prod, item, vender, avancar, online, para, sair }) {
  const dia = pratoDoDia(semanaDeHoje());
  const extra = (nome, ...quais) => ({ addonIds: quais.map((q) => prod[nome].addons.find((a) => a.name === q).id) });
  const sem = (nome) => ({ removedIngredientIds: [ing[nome]] });

  for (const [nome, itens] of [["Patrícia", [item(dia, 2)]], ["Roberto", [item("Frango grelhado"), item("Suco de laranja")]], ["Débora", [item("Parmegiana de frango"), item("Pudim de leite")]]]) {
    await avancar((await vender(itens, { customerName: nome })).id, "entregue");
  }
  await avancar((await vender([item("Carne de panela", 1, sem("Feijão")), item("Refrigerante")], { customerName: "Gustavo", paymentMethod: "debito" })).id, "preparo");
  await online("Luciana", "pix", [item(dia, 1, { tamanho: "Grande" })], { notes: "Retiro às 12h15" });
  // Pedido de empresa: muitos itens, cada um de um jeito.
  await online("Sérgio", "credito", [
    item("Frango grelhado", 3), item("Frango grelhado", 2, sem("Salada")), item("Carne de panela", 2, extra("Carne de panela", "Ovo frito")), item(dia, 3), item("Refrigerante", 6),
  ], { ...para("Tatuapé", "Rua Tuiuti", "2100", { complement: "sala 54", reference: "deixar na portaria" }), notes: "Nota no nome da empresa" });
  await online("Tatiane", "pix", [item("Monte a sua marmita", 1, extra("Monte a sua marmita", "Carne de panela", "Legumes", "Farofa"))], para("Mooca", "Rua da Mooca", "1500", { complement: "apto 32" }));
  const pronto = await online("Eduardo", "dinheiro", [item(dia), item("Água mineral")], { receivedCents: 5000, ...para("Belém", "Rua Belém", "88") });
  await avancar(pronto.id, "pronto");
  for (const [nome, bairro, rua, numero, itens] of [
    ["Vanessa", "Penha", "Rua Padre João", "310", [item("Kit 5 marmitas congeladas", 1, extra("Kit 5 marmitas congeladas", "Frango grelhado", "Frango grelhado", "Carne de panela", "Carne de panela", "Carne de panela"))]],
    ["Anderson", "Tatuapé", "Rua Apucarana", "745", [item("Estrogonofe de frango", 2), item("Pudim de leite", 2)]],
  ]) await sair((await online(nome, "pix", itens, para(bairro, rua, numero))).id);

  // Cada prato do dia no seu dia da semana. Só agora: as vendas de exemplo passaram pela API, que recusaria os outros dias.
  const { categories } = await api("GET", "/catalog");
  for (const { id, images, groups, addons, ...p } of categories.find((c) => c.name === "Prato do dia").products) {
    await api("PATCH", `/catalog/products/${id}`, {
      ...p, groups, weekdays: DO_DIA.flatMap((nome, d) => (nome === p.name ? [d] : [])),
      recipe: p.recipe.map(({ ingredientId, quantityMilli, removable, sizeQuantities }) => ({ ingredientId, quantityMilli, removable, sizeQuantities })),
      addons: addons.map(({ groupId, ...a }) => ({ ...a, group: groupId && groups.findIndex((g) => g.id === groupId) })),
    });
  }
}

export default {
  empresa: {
    name: "Marmitaria Panela de Casa", serviceFeeBps: 0, addressCep: "03085000", addressStreet: "Rua Tuiuti", addressNumber: "1200",
    addressDistrict: "Tatuapé", addressCity: "São Paulo", addressState: "SP",
  },
  dono: "Célia Ramos",
  garcom: "Wesley Souza",
  ingredientes,
  cardapio,
  entrega,
  clientes,
  // Vendas por dia da semana (domingo a sábado), só no almoço: 10h45 às 14h30. Domingo não abre.
  porDia: [0, 14, 12, 16, 12, 13, 10],
  horario: [645, 870],
  // O mesmo no cardápio online, de segunda a sábado.
  turnos: [1, 2, 3, 4, 5, 6].map((day) => ({ day, open: 645, close: 870 })),
  usaMesas: false,
  combos,
  agora,
};
