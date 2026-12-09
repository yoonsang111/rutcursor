import { pathToFileURL } from 'node:url';

function expectedRun(runs, now) {
  const expected = new Date(now);
  expected.setUTCHours(22, 45, 0, 0);
  if (expected > now) expected.setUTCDate(expected.getUTCDate() - 1);
  return runs.filter(({ event, created_at }) =>
    event === 'schedule' && Date.parse(created_at) >= expected.getTime() && Date.parse(created_at) <= now.getTime(),
  ).sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at))[0];
}

export function scheduledRunStatus(runs, now = new Date()) {
  const run = expectedRun(runs, now);
  if (!run) return 'missing';
  if (run.status !== 'completed') return 'incomplete';
  return run.conclusion === 'success' ? 'success' : 'failed';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const repository = 'yoonsang111/rutcursor';
    const response = await fetch(
      `https://api.github.com/repos/${repository}/actions/workflows/preview-product-batch.yml/runs?branch=main&event=schedule&per_page=30`,
      { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }, signal: AbortSignal.timeout(15000) },
    );
    if (!response.ok) throw new Error(`GitHub Actions HTTP ${response.status}`);
    const runs = (await response.json()).workflow_runs;
    const now = new Date();
    const status = scheduledRunStatus(runs, now);
    if (status !== 'success') throw new Error(`상품 배치 정기 실행 확인 결과: ${status}`);
    const { id } = expectedRun(runs, now);
    if (!Number.isSafeInteger(id)) throw new Error('실행 ID를 확인할 수 없습니다');
    const jobsResponse = await fetch(
      `https://api.github.com/repos/${repository}/actions/runs/${id}/jobs`,
      { headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }, signal: AbortSignal.timeout(15000) },
    );
    if (!jobsResponse.ok) throw new Error(`GitHub Actions Jobs HTTP ${jobsResponse.status}`);
    const { jobs } = await jobsResponse.json();
    if (!jobs.some((job) => job.name === 'preview' && job.steps?.some(
      (step) => step.name === 'Preview and report counts' && step.conclusion === 'success',
    ))) throw new Error('배치 미리보기 단계가 성공한 기록이 없습니다');
    console.log('상품 배치 정기 실행 완료');
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
  }
}
