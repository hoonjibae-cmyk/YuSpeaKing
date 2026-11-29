import {NextResponse} from 'next/server';
export const dynamic='force-dynamic';
// Superseded by Maeil's idempotent 15:00 KST report worker.
export async function GET(){return NextResponse.json({ok:true,skipped:true,reason:'migrated-to-maeil-15-kst'},{headers:{'Cache-Control':'no-store'}});}
