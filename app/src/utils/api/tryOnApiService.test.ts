import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type * as Service from './tryOnApiService'

// The service reads the API URL from a build-time global when it loads
const API = 'https://api.test/v1'
let service: typeof Service

beforeAll(async () => {
  vi.stubGlobal('__TRY_ON_API_URL__', API)
  service = await import('./tryOnApiService')
})

// The URL is read once, at load; only the fetch stubs need undoing
afterEach(() => {
  vi.unstubAllGlobals()
})

const sentRequest = (fetchMock: ReturnType<typeof vi.fn>) => {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
  return {
    url,
    headers: init.headers as Record<string, string>,
    body: JSON.parse(init.body as string),
  }
}

const mockFetch = () => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ operation_id: 'op-1' })))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('operationRequestBody', () => {
  it('has no try_on_type without a type', () => {
    expect(service.operationRequestBody('img-1', ['sku-1'])).toEqual({
      uploaded_image_id: 'img-1',
      sku_ids: ['sku-1'],
    })
    expect(service.operationRequestBody('img-1', ['sku-1'], null)).not.toHaveProperty('try_on_type')
  })

  it('sends the type as try_on_type', () => {
    expect(service.operationRequestBody('img-1', ['a', 'b'], 'ultra_fidelity')).toEqual({
      uploaded_image_id: 'img-1',
      sku_ids: ['a', 'b'],
      try_on_type: 'ultra_fidelity',
    })
  })
})

describe('createOperation', () => {
  it('keyless: the API key header, and the body without a type as before', async () => {
    const fetchMock = mockFetch()
    await service.TryOnApiService.createOperation('img-1', ['sku-1'], { apiKey: 'key-1' })

    const { url, headers, body } = sentRequest(fetchMock)
    expect(url).toBe(`${API}/sku_try_on_operations`)
    expect(headers['x-api-key']).toBe('key-1')
    expect(headers['Authorization']).toBeUndefined()
    expect(body).toEqual({ uploaded_image_id: 'img-1', sku_ids: ['sku-1'] })
  })

  it('keyless with a type: try_on_type in the body', async () => {
    const fetchMock = mockFetch()
    await service.TryOnApiService.createOperation(
      'img-1',
      ['sku-1'],
      { apiKey: 'key-1' },
      { tryOnType: 'flash' },
    )

    expect(sentRequest(fetchMock).body.try_on_type).toBe('flash')
  })

  it('JWT: the bearer token, not the key, and the type in the body', async () => {
    const fetchMock = mockFetch()
    await service.TryOnApiService.createOperation(
      'img-1',
      ['top', 'skirt'],
      { subscriptionId: 'sub-1' },
      { jwtToken: 'jwt-1', tryOnType: 'ultra_fidelity' },
    )

    const { headers, body } = sentRequest(fetchMock)
    expect(headers['Authorization']).toBe('Bearer jwt-1')
    expect(headers['x-user-id']).toBeUndefined()
    expect(body).toEqual({
      uploaded_image_id: 'img-1',
      sku_ids: ['top', 'skirt'],
      try_on_type: 'ultra_fidelity',
    })
  })
})
