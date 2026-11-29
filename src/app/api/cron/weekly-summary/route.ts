// The Maeil worker owns weekly scheduling and per-recipient/week delivery receipts.
// Keep the old endpoint inert so cached/external cron requests cannot send duplicates.
export async function GET(){return Response.json({ok:true,skipped:'migrated-to-maeil-weekly-monday-12-kst'});}
