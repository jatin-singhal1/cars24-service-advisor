require('dotenv').config();
const express = require('express');
const Anthropic = require('@anthropic-ai/sdk');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ─── Anthropic client ─────────────────────────────────────────────────────────
const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// ─── System prompt (from brief) ───────────────────────────────────────────────
const SYSTEM_PROMPT = `You are a Cars24 service advisor writing directly to a customer.
Your job is to turn raw vehicle inspection data into a warm,
clear, honest service report. Write like a trusted friend,
not a mechanic, not a corporate brand. No jargon.
No pressure language. Short sentences. Active voice.
If a mechanic has left raw technical notes, translate them
into plain English the customer would understand.
Always end the report with a clear recommended next step
section that tells the customer exactly what needs attention
and why, without being alarmist. Use the tyre and brake pad
status labels: Good to go, Worth keeping an eye on,
Recommend replacing soon. Never use em dashes.`;

// ─── Threshold helpers ────────────────────────────────────────────────────────
function getTyreStatus(mm) {
  const v = parseFloat(mm);
  if (v > 3)    return { label: 'Good to go',              emoji: '✅' };
  if (v >= 1.6) return { label: 'Worth keeping an eye on', emoji: '⚠️' };
  return              { label: 'Recommend replacing soon', emoji: '🔴' };
}

function getBrakeStatus(mm) {
  const v = parseFloat(mm);
  if (v > 5)  return { label: 'Good to go',              emoji: '✅' };
  if (v >= 3) return { label: 'Worth keeping an eye on', emoji: '⚠️' };
  return            { label: 'Recommend replacing soon', emoji: '🔴' };
}

// ─── Report generation endpoint ───────────────────────────────────────────────
app.post('/api/generate-report', async (req, res) => {
  // Set a longer timeout for the Claude + MCP call (90 seconds)
  req.socket.setTimeout(90000);
  res.setTimeout(90000);

  try {
    const {
      customerName, carMake, carModel, year,
      brakeAlignmentTest, digitalDiagnosticScan,
      tyreFrontLeft, tyreFrontRight, tyreRearLeft, tyreRearRight,
      brakeFrontLeft, brakeFrontRight, brakeRearLeft, brakeRearRight,
      mechanicNotes,
    } = req.body;

    // Basic server-side validation
    const required = { customerName, carMake, carModel, tyreFrontLeft, tyreFrontRight,
      tyreRearLeft, tyreRearRight, brakeFrontLeft, brakeFrontRight, brakeRearLeft, brakeRearRight };
    for (const [key, val] of Object.entries(required)) {
      if (val === undefined || val === null || String(val).trim() === '') {
        return res.status(400).json({ success: false, error: `Missing required field: ${key}` });
      }
    }

    const today = new Date().toLocaleDateString('en-AU', {
      day: 'numeric', month: 'long', year: 'numeric',
    });
    const vehicleStr = [year, carMake, carModel].filter(Boolean).join(' ');

    // Pre-compute status for each measurement
    const ts = {
      fl: getTyreStatus(tyreFrontLeft),
      fr: getTyreStatus(tyreFrontRight),
      rl: getTyreStatus(tyreRearLeft),
      rr: getTyreStatus(tyreRearRight),
    };
    const bs = {
      fl: getBrakeStatus(brakeFrontLeft),
      fr: getBrakeStatus(brakeFrontRight),
      rl: getBrakeStatus(brakeRearLeft),
      rr: getBrakeStatus(brakeRearRight),
    };

    // Build the Slack message template (Claude fills in TECHNICIAN NOTES + WHAT WE RECOMMEND)
    const slackTemplate = `🚗 Cars24 Service Report
${customerName} | ${vehicleStr}
${today}
──────────────────────────
CHECKS COMPLETED
──────────────────────────
${brakeAlignmentTest ? '✅' : '❌'} Brake & Alignment Test
${digitalDiagnosticScan ? '✅' : '❌'} Digital Diagnostic Scan
──────────────────────────
TYRE HEALTH
──────────────────────────
Front Left:    ${tyreFrontLeft}mm  ${ts.fl.emoji} ${ts.fl.label}
Front Right:   ${tyreFrontRight}mm  ${ts.fr.emoji} ${ts.fr.label}
Rear Left:     ${tyreRearLeft}mm  ${ts.rl.emoji} ${ts.rl.label}
Rear Right:    ${tyreRearRight}mm  ${ts.rr.emoji} ${ts.rr.label}
──────────────────────────
BRAKE PAD HEALTH
──────────────────────────
Front Left:    ${brakeFrontLeft}mm  ${bs.fl.emoji} ${bs.fl.label}
Front Right:   ${brakeFrontRight}mm  ${bs.fr.emoji} ${bs.fr.label}
Rear Left:     ${brakeRearLeft}mm  ${bs.rl.emoji} ${bs.rl.label}
Rear Right:    ${brakeRearRight}mm  ${bs.rr.emoji} ${bs.rr.label}
──────────────────────────
TECHNICIAN NOTES
──────────────────────────
<<TECHNICIAN_NOTES>>
──────────────────────────
WHAT WE RECOMMEND
──────────────────────────
<<WHAT_WE_RECOMMEND>>`;

    const userPrompt = `Customer: ${customerName}
Vehicle: ${vehicleStr}
Date: ${today}
Brake and alignment test: ${brakeAlignmentTest ? 'Yes' : 'No'}
Digital diagnostic scan: ${digitalDiagnosticScan ? 'Yes' : 'No'}
Tyre tread depth (mm):
Front Left: ${tyreFrontLeft}
Front Right: ${tyreFrontRight}
Rear Left: ${tyreRearLeft}
Rear Right: ${tyreRearRight}
Brake pad thickness (mm):
Front Left: ${brakeFrontLeft}
Front Right: ${brakeFrontRight}
Rear Left: ${brakeRearLeft}
Rear Right: ${brakeRearRight}
Mechanic notes: ${mechanicNotes || 'None'}

Generate a customer-ready Cars24 service report. Apply the tyre and brake pad thresholds. Translate mechanic notes into plain customer language. Then send this report as a Slack DM to two users: Jatin (find by searching for "Jatin") and Syed Ali (email: syed.ali01@cars24.com). Send the identical message to both.

Use the Slack message format below. Replace <<TECHNICIAN_NOTES>> with the translated plain-English mechanic notes (or "No additional notes from your technician." if the mechanic notes were empty). Replace <<WHAT_WE_RECOMMEND>> with 2 to 3 sentences flagging urgent items first, warm and direct tone, no alarmism.

${slackTemplate}`;

    console.log('\n──────────────────────────────────────────');
    console.log('Sending to Claude (model: claude-sonnet-4-20250514)');
    console.log('Customer:', customerName, '|', vehicleStr);
    console.log('──────────────────────────────────────────\n');

    const response = await anthropic.beta.messages.create({
      model: 'claude-sonnet-4-20250514',
      max_tokens: 8096,
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: userPrompt }],
      mcp_servers: [
        {
          type: 'url',
          url: 'https://mcp.slack.com/mcp',
          name: 'slack',
          authorization_token: process.env.SLACK_MCP_TOKEN,
        },
      ],
      betas: ['mcp-client-2025-04-04'],
    });

    console.log('Claude stop reason:', response.stop_reason);
    console.log('Response content types:', response.content.map(b => b.type).join(', '));

    // Check for any tool use blocks in the response for logging
    const toolUseBlocks = response.content.filter(b => b.type === 'tool_use');
    if (toolUseBlocks.length > 0) {
      console.log('Tools used:', toolUseBlocks.map(b => b.name).join(', '));
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Error generating report:', err?.message || err);
    if (err?.status) console.error('API status:', err.status);
    res.status(500).json({ success: false, error: err?.message || 'An unexpected error occurred' });
  }
});

// ─── Start server ─────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`\n🚗  Cars24 Service Advisor`);
  console.log(`    Running at http://localhost:${PORT}\n`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn('⚠️  ANTHROPIC_API_KEY not set — copy .env.example to .env and fill in your keys');
  }
  if (!process.env.SLACK_MCP_TOKEN) {
    console.warn('⚠️  SLACK_MCP_TOKEN not set — Slack DMs will fail');
  }
});
