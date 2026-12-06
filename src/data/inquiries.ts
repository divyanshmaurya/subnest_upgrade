// Six fictional inbound inquiries. Email domains use the reserved .example TLD.
import type { Inquiry } from '../../shared/types';

export const SAMPLE_INQUIRIES: Inquiry[] = [
  {
    id: 'inq-broker',
    channel: 'Broker email',
    from: 'Dana Whitcombe <dana@fairlight-advisors.example>',
    receivedAt: '2026-12-04T09:12:00',
    subject: 'Requirement: Lattimer Robotics, 10–12K RSF, Q2 2027',
    body: `Hi team,

I represent Lattimer Robotics Inc., a robotics software company with about 60 employees that is outgrowing its current space.

Requirement:
- 10,000 to 12,000 RSF, ideally a full floor with good light
- Budget up to $75.00 per RSF, full service
- Target occupancy Q2 2027
- 7 to 10 year term

Could you send availability and floor plans for anything that fits? Happy to schedule tours next week.

Best,
Dana Whitcombe
Senior Associate, Fairlight Tenant Advisors`,
  },
  {
    id: 'inq-web-wealth',
    channel: 'Web form',
    from: 'Tamsin Okafor-Reyes <tamsin@gildenmoor.example>',
    receivedAt: '2026-12-04T14:40:00',
    subject: 'Website inquiry: office space',
    body: `Name: Tamsin Okafor-Reyes
Company: Gildenmoor Wealth Partners
Email: tamsin@gildenmoor.example
Space needed: about 5,000 sq ft
Budget: $65–70 per sq ft
Move-in: March 2027
Message: We're a wealth management firm looking for a quiet, professional space with a reception area and one large conference room.`,
  },
  {
    id: 'inq-web-pt',
    channel: 'Web form',
    from: 'Marcus Ellery-Vance <marcus@fernhillpt.example>',
    receivedAt: '2026-12-05T08:05:00',
    subject: 'Website inquiry: clinic space',
    body: `Name: Marcus Ellery-Vance
Company: Fernhill Physical Therapy
Email: marcus@fernhillpt.example
Space needed: 2,500 - 3,000 sq ft
Budget: $60/sf max
Move-in: February 2027
Message: Outpatient physical therapy clinic. We prefer a low floor with good elevator access. A 10-year lease is preferred.`,
  },
  {
    id: 'inq-vague',
    channel: 'Email',
    from: 'jk.trader@mailbox.example',
    receivedAt: '2026-12-05T11:31:00',
    subject: 'space?',
    body: `hi do u have any office space available? pls send info and prices thx

Sent from my phone`,
  },
  {
    id: 'inq-spam',
    channel: 'Web form',
    from: 'growth@rankboost-seo.example',
    receivedAt: '2026-12-05T16:02:00',
    subject: 'Guaranteed #1 ranking for your building!!!',
    body: `Dear Property Owner,

We GUARANTEE first-page search rankings for your commercial listings in 7 days or your money back! Limited offer: 80% off our premium SEO package. Click here to claim your discount now.

Reply STOP to unsubscribe.`,
  },
  {
    id: 'inq-es',
    channel: 'Email',
    from: 'Lucía Barrenechea <lbarrenechea@andavia.example>',
    receivedAt: '2026-12-06T07:48:00',
    subject: 'Consulta: oficinas en Nueva York para Andavia Logística',
    body: `Buenos días:

Soy Lucía Barrenechea, directora de operaciones de Andavia Logística, una empresa de logística y comercio exterior con sede en Monterrey. Vamos a abrir nuestra primera oficina en Nueva York y buscamos un espacio para unas 40 personas.

Necesitamos aproximadamente 8.000 pies cuadrados, con un presupuesto de hasta 70 dólares por pie cuadrado al año. Nos gustaría mudarnos en julio de 2027, con un contrato de cinco años.

¿Podrían enviarnos las opciones disponibles y proponer horarios para una visita?

Saludos cordiales,
Lucía Barrenechea
Directora de Operaciones
Andavia Logística S.A. de C.V.`,
  },
];
