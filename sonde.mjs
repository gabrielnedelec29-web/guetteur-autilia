// Guetteur d'autilia.fr : lecture seule, deux sondes, alerte Telegram après 2 tours ratés d'affilée,
// rappel toutes les heures, message de retour. L'état vit dans etat.json (commité seulement s'il change).
import { readFileSync, writeFileSync } from 'node:fs'

const cibles = [
  { nom: "Site (page d'accueil)", url: 'https://autilia.fr/', ok: async (r) => r.status === 200 },
  { nom: 'Serveur + base (keep-warm)', url: 'https://autilia.fr/api/keep-warm', ok: async (r) => r.status === 200 && (await r.json()).ok === true },
]

async function sonder(c) {
  for (let essai = 1; essai <= 2; essai++) {
    const t0 = Date.now()
    try {
      const r = await fetch(c.url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'guetteur-autilia' } })
      if (await c.ok(r)) return { ok: true, detail: `${r.status} en ${Date.now() - t0} ms` }
      if (essai === 2) return { ok: false, detail: `réponse ${r.status}` }
    } catch (e) {
      if (essai === 2) return { ok: false, detail: `pas de réponse (${String(e.message || e).slice(0, 80)})` }
    }
    await new Promise((res) => setTimeout(res, 10000))
  }
}

const avant = readFileSync('etat.json', 'utf8')
const etat = JSON.parse(avant)
const resultats = []
for (const c of cibles) resultats.push({ nom: c.nom, ...(await sonder(c)) })
const enPanne = resultats.filter((r) => !r.ok)
const heure = new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })
let message = null
if (enPanne.length) {
  etat.echecs += 1
  if (etat.echecs === 1) etat.debutPanne = heure
  if (etat.echecs === 2 || (etat.echecs > 2 && (etat.echecs - 2) % 12 === 0)) {
    message = `🔴 AUTILIA — le site ne répond plus (depuis ${etat.debutPanne})\n\n` + enPanne.map((r) => `• ${r.nom} : ${r.detail}`).join('\n') + `\n\nLes appels peuvent échouer. Vérifier https://autilia.fr et le tableau de bord Vercel.`
  }
} else {
  if (etat.echecs >= 2) message = `🟢 AUTILIA — le site répond de nouveau (${heure}). Panne commencée vers ${etat.debutPanne}.`
  etat.echecs = 0
  etat.debutPanne = null
}
console.log(heure, JSON.stringify(resultats))
if (message) {
  const r = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: process.env.TELEGRAM_CHAT, text: message }),
  })
  console.log('telegram', r.status)
  if (!r.ok) process.exitCode = 1
}
const apres = JSON.stringify(etat, null, 2) + '\n'
if (apres !== avant) writeFileSync('etat.json', apres)
