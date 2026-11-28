import { registerMissionScript } from "../scriptEngine";

export const boasVindasScript = registerMissionScript({
  id: "boas_vindas_cerrado",
  title: "O Começo no Cerrado",
  description: "Converse com o Seu Raimundo na Praça dos Girassóis e faça o reconhecimento até a Oficina.",
  cooldown: 45,
  giver: {
    id: "seu_raimundo",
    name: "Seu Raimundo",
    role: "Veterano de Palmas",
    zoneId: "praca_girassois",
    offsetX: 30,
    offsetY: -32,
    rot: Math.PI * 0.5,
    color: "#f9c80e",
    greeting: [
      {
        speaker: "Seu Raimundo",
        mood: "happy",
        text: "Chegou agora em Capim Dourado, parceiro? Palmas tá crescendo rápido, mas aqui quem corre atrás faz nome!",
      },
      {
        speaker: "Seu Raimundo",
        mood: "neutral",
        text: "Dá um pulo ali na minha oficina lá pro norte pra conferir a área e conversa com o Chico. Na volta te pago um café reforçado.",
      },
    ],
    acceptLabel: "Pode deixar, tô indo!",
    declineLabel: "Mais tarde",
  },
  extraNpcs: [
    {
      id: "mecanico_chico",
      name: "Chico Mecânico",
      role: "Oficina do Seu Raimundo",
      zoneId: "oficina",
      offsetX: 0,
      offsetY: 12,
      rot: Math.PI * 0.5,
      color: "#38bdf8",
      greeting: [],
    },
  ],
  steps: [
    {
      kind: "go_to",
      zoneId: "oficina",
      text: "Vá até a Oficina do Seu Raimundo no setor norte",
    },
    {
      kind: "talk",
      npcId: "mecanico_chico",
      text: "Converse com Chico Mecânico na Oficina",
      buttonLabel: "Combinado, vou avisar o Raimundo",
      lines: [
        {
          speaker: "Chico Mecânico",
          mood: "happy",
          text: "Opa! O Seu Raimundo que te mandou? A oficina tá aberta 24h pra revisão, pneu e funilaria.",
        },
        {
          speaker: "Chico Mecânico",
          mood: "neutral",
          text: "Volta lá na Praça dos Girassóis e avisa pro velho que o movimento hoje tá tranquilo!",
        },
      ],
    },
    {
      kind: "talk",
      npcId: "seu_raimundo",
      text: "Retorne à Praça dos Girassóis e fale com Seu Raimundo",
      buttonLabel: "Pegar pagamento",
      lines: [
        {
          speaker: "Seu Raimundo",
          mood: "happy",
          text: "Show de bola! Tá aqui tua parte pelo corre. Quando quiser mais trampo, fica de olho na cidade e no celular.",
        },
      ],
    },
  ],
  reward: {
    money: 350,
    items: [{ itemId: "medkit", count: 1 }],
  },
});
