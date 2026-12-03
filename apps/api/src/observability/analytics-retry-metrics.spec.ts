import { summarizeRetryMetrics } from './analytics-retry-metrics';
const timing = (attempt:number) => ({attempt, startedAtMs:attempt*1000, finishedAtMs:attempt*1000+10,durationMs:10});
const success = (attempt:number) => ({...timing(attempt),outcome:'success',stopReason:'success'});
const failure = (attempt:number, extra:object = {}) => ({...timing(attempt),outcome:'failure',classification:{retryable:true,reason:'http_retryable',statusCode:503},...extra});
const retry = (attempt:number) => failure(attempt,{nextDelayMs:250});
const step = (retryAttempts:unknown,status='SUCCESS',nodeType='httpRequest') => ({nodeType,status,retryAttempts});

describe('Retry analytics contract',()=>{
  test('empty cohort has no invented coverage',()=>{
    expect(summarizeRetryMetrics([])).toEqual({eligibleSteps:0,recordedSteps:0,unavailableSteps:0,invalidSteps:0,attempts:0,retries:0,retriedSteps:0,recoveredSteps:0,failedStepsWithRetries:0,terminalFailureSteps:0,openHistorySteps:0,coveragePct:null});
  });
  test('ignores skipped, pending and non-HTTP steps',()=>{
    expect(summarizeRetryMetrics([step([success(1)],'SKIPPED'),step([success(1)],'PENDING'),step([success(1)],'SUCCESS','condition')])).toEqual(summarizeRetryMetrics([]));
  });
  test('distinguishes missing from malformed and oversized histories',()=>{
    const result = summarizeRetryMetrics([step(null),step(undefined),step([]),step({}),step([{}]),{...step(null),oversized:true}]);
    expect(result).toMatchObject({eligibleSteps:6,unavailableSteps:3,invalidSteps:3,recordedSteps:0,attempts:0,retries:0,coveragePct:0});
  });
  test('malformed sequences and classifications never contribute partial counts',()=>{
    const bad = [[success(2)],[success(1),success(2)],[retry(1),success(3)],[retry(1),failure(2,{nextDelayMs:0})],Array(5).fill(retry(1)),[failure(1,{nextDelayMs:250,classification:{retryable:true,reason:'http_retryable',statusCode:401}})]];
    for (const h of bad) expect(summarizeRetryMetrics([step(h)])).toMatchObject({invalidSteps:1,attempts:0,retries:0,recordedSteps:0});
  });
  test('separates recovery, failed steps, terminal failure and no-retry success',()=>{
    const result = summarizeRetryMetrics([step([retry(1),retry(2),success(3)]),step([success(1)]),step([retry(1),failure(2,{stopReason:'attempt_limit'})],'FAILED'),step([failure(1,{stopReason:'attempt_limit'})],'FAILED'),step(null)]);
    expect(result).toEqual({eligibleSteps:5,recordedSteps:4,unavailableSteps:1,invalidSteps:0,attempts:7,retries:3,retriedSteps:2,recoveredSteps:1,failedStepsWithRetries:1,terminalFailureSteps:2,openHistorySteps:0,coveragePct:80});
  });
  test('counts only completed attempts in an open or interrupted history',()=>{
    const result = summarizeRetryMetrics([step([retry(1)],'RUNNING'),step([retry(1),retry(2)],'FAILED')]);
    expect(result).toMatchObject({attempts:3,retries:1,retriedSteps:1,recoveredSteps:0,failedStepsWithRetries:1,openHistorySteps:2,terminalFailureSteps:0,coveragePct:100});
  });
  test('a successful final attempt alone does not make a failed step recovered',()=>{
    expect(summarizeRetryMetrics([step([retry(1),success(2)],'FAILED')])).toMatchObject({attempts:2,retries:1,recoveredSteps:0,failedStepsWithRetries:1,terminalFailureSteps:0});
  });
  test('does not mutate or expose unrecognized fields from histories',()=>{
    const history = [{...retry(1),raw:'synthetic-private'},success(2)];
    const before = JSON.stringify(history);
    const result = summarizeRetryMetrics([step(history)]);
    expect(JSON.stringify(history)).toBe(before); expect(JSON.stringify(result)).not.toContain('synthetic-private');
  });
});
