// TTS 合成并发调度器：全局最多 4 个请求，课程与临时各最多 2 个，避免语音服务端限流
const GLOBAL_LIMIT = 4
const BUCKET_LIMIT = 2

type Channel = 'course' | 'temp'

let globalActive = 0
const globalWaiters: (() => void)[] = []
const bucketActive: Record<Channel, number> = { course: 0, temp: 0 }
const bucketWaiters: Record<Channel, (() => void)[]> = { course: [], temp: [] }

function acquireSlot(
  active: () => number,
  waiters: (() => void)[],
  limit: number,
  onAcquire: () => void
): Promise<void> {
  if (active() < limit) {
    onAcquire()
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    waiters.push(() => {
      onAcquire()
      resolve()
    })
  })
}

function releaseSlot(waiters: (() => void)[]): void {
  const next = waiters.shift()
  if (next) next()
}

async function acquire(channel: Channel): Promise<void> {
  // 先拿本通道令牌，再拿全局令牌，保证两个上限同时成立
  await acquireSlot(
    () => bucketActive[channel],
    bucketWaiters[channel],
    BUCKET_LIMIT,
    () => {
      bucketActive[channel]++
    }
  )
  try {
    await acquireSlot(
      () => globalActive,
      globalWaiters,
      GLOBAL_LIMIT,
      () => {
        globalActive++
      }
    )
  } catch (err) {
    bucketActive[channel]--
    releaseSlot(bucketWaiters[channel])
    throw err
  }
}

function release(channel: Channel): void {
  globalActive--
  releaseSlot(globalWaiters)
  bucketActive[channel]--
  releaseSlot(bucketWaiters[channel])
}

// 在并发限制内执行 TTS 合成
export async function runWithTtsLimit<T>(channel: Channel, task: () => Promise<T>): Promise<T> {
  await acquire(channel)
  try {
    return await task()
  } finally {
    release(channel)
  }
}
