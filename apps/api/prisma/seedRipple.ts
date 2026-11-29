import fs from 'fs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const filePath =
    '/Users/lasya/Library/Containers/net.whatsapp.WhatsApp/Data/tmp/documents/D3866F40-2128-4DEC-A8E2-4532A290462A/PS02_Ripple_Effect.xlsx';
  const buf = fs.readFileSync(filePath);
  const form = new FormData();
  form.append(
    'file',
    new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    'PS02_Ripple_Effect.xlsx'
  );

  const aiRes = await fetch('http://127.0.0.1:8000/ripple/ingest', { method: 'POST', body: form });
  if (!aiRes.ok) {
    throw new Error(`AI ingest failed: ${await aiRes.text()}`);
  }
  const parsed: any = await aiRes.json();

  await prisma.$transaction(async (tx) => {
    for (const e of parsed.employees || []) {
      await tx.rippleEmployee.upsert({
        where: { employeeId: e.employee_id },
        update: {
          team: e.team,
          role: e.role,
          managerId: e.manager_id,
          clearance: e.clearance,
        },
        create: {
          employeeId: e.employee_id,
          team: e.team,
          role: e.role,
          managerId: e.manager_id,
          clearance: e.clearance,
        },
      });
    }

    for (const w of parsed.work_items || []) {
      await tx.rippleWorkItem.upsert({
        where: { workId: w.work_id },
        update: {
          programId: w.program_id,
          deliverable: w.deliverable,
          ownerId: w.owner_id,
          team: w.team,
          status: w.status,
          dueDate: w.due_date ? String(w.due_date).slice(0, 10) : null,
          visibility: w.visibility,
        },
        create: {
          workId: w.work_id,
          programId: w.program_id,
          deliverable: w.deliverable,
          ownerId: w.owner_id,
          team: w.team,
          status: w.status,
          dueDate: w.due_date ? String(w.due_date).slice(0, 10) : null,
          visibility: w.visibility,
        },
      });
    }

    for (const dep of parsed.dependencies || []) {
      await tx.rippleDependency.upsert({
        where: {
          dependentWorkId_prerequisiteWorkId: {
            dependentWorkId: dep.dependent_work_id,
            prerequisiteWorkId: dep.prerequisite_work_id,
          },
        },
        update: { relationship: dep.relationship || 'requires' },
        create: {
          dependentWorkId: dep.dependent_work_id,
          prerequisiteWorkId: dep.prerequisite_work_id,
          relationship: dep.relationship || 'requires',
        },
      });
    }

    for (const d of parsed.decisions || []) {
      await tx.businessDecision.upsert({
        where: { decisionId: d.decision_id },
        update: {
          timestamp: new Date(d.timestamp),
          programId: d.program_id,
          rootWorkId: d.root_work_id,
          deciderId: d.decider_id,
          decisionType: d.decision_type,
          status: d.status,
          visibility: d.visibility,
          reversesId: d.reverses_id,
          decisionText: d.decision_text,
        },
        create: {
          decisionId: d.decision_id,
          timestamp: new Date(d.timestamp),
          programId: d.program_id,
          rootWorkId: d.root_work_id,
          deciderId: d.decider_id,
          decisionType: d.decision_type,
          status: d.status,
          visibility: d.visibility,
          reversesId: d.reverses_id,
          decisionText: d.decision_text,
        },
      });
    }
  });

  console.log('Seeded PS02_Ripple_Effect.xlsx:', parsed.counts);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
