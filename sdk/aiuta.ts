import {
  AiutaConfiguration,
  AiutaMode,
  AiutaSizeFitOptions,
  AiutaTryOnOptions,
  validTryOnType,
} from '@lib/config'
import { createLogger, type Logger } from '@lib/logger'
import IframeManager from './iframe'
import MessageHandler from './handler'
import AnalyticsTracker from './analytics'

/**
 * Aiuta SDK main class
 *
 * Manages the virtual try-on experience by coordinating iframe lifecycle,
 * message handling, and analytics tracking. Automatically removes any existing
 * iframe when a new instance is created.
 *
 * @example
 * ```typescript
 * const aiuta = new Aiuta({
 *   auth: { apiKey: 'your-api-key' }
 * });
 *
 * // Start try-on for a product
 * await aiuta.tryOn('product-123');
 *
 * // Or for multiple products
 * await aiuta.tryOn(['product-1', 'product-2']);
 *
 * // Manually cleanup when done
 * aiuta.destroy();
 * ```
 */
export default class Aiuta {
  /** Analytics tracker for user behavior and events */
  private analytics: AnalyticsTracker

  /** Manager for iframe creation, lifecycle, and interaction */
  private iframeManager: IframeManager

  /** Handler for communication between parent window and iframe */
  private messageHandler: MessageHandler

  /** Logger instance for debugging and monitoring */
  private logger: Logger

  /** Flag indicating if this instance has been destroyed */
  private isDestroyed: boolean = false

  /**
   * Creates a new Aiuta SDK instance
   *
   * Automatically removes any existing iframe from the DOM to ensure
   * a clean state. This handles cases where a previous instance was
   * created or the instance reference was lost.
   *
   * @param configuration - SDK configuration including auth, analytics, and UI settings
   */
  constructor(configuration: AiutaConfiguration) {
    const isLoggingEnabled = configuration.debugSettings?.isLoggingEnabled ?? false
    this.logger = createLogger('aiuta:sdk', isLoggingEnabled)

    this.analytics = new AnalyticsTracker(configuration.analytics, this.logger)
    this.iframeManager = new IframeManager(configuration, this.logger)
    this.iframeManager.removeIframe()
    this.messageHandler = new MessageHandler(
      this.analytics,
      this.iframeManager,
      configuration,
      this.logger,
    )

    this.analytics.track({ type: 'configure' })

    // Preload the iframe so the app bundle downloads and boots in the background
    // before the first tryOn — on a slow connection this is the difference
    // between an instant open and waiting (or timing out) on click. The app
    // re-broadcasts its handshake HELLO until the SDK connects on tryOn.
    this.iframeManager.ensureIframe().catch((error) => {
      this.logger.warn('Aiuta iframe preload failed:', error)
    })
  }

  /**
   * Starts the virtual try-on experience for one or more products
   *
   * Opens the Aiuta iframe with the specified product(s) and initiates
   * the try-on flow. Tracks analytics for the session.
   *
   * @param productId - Single product ID or array of product IDs to try on
   * @param options - Either a bare mode string (legacy) or an options object:
   *   - `mode` - Try-on mode driving the UI context (onboarding, photo
   *     guidance, error texts); the generation flow itself is identical.
   *     Defaults to 'general'.
   *   - `gender` - Product gender; defaults the predefined-model picker to the
   *     matching category for this try-on.
   *   - `tryOnType` - 'flash' or 'ultra_fidelity', sent to the API as
   *     `try_on_type`. Omitted, the API picks the type.
   * @returns Promise that resolves when try-on is initiated
   * @throws Error if this instance has been destroyed. Create a new Aiuta instance instead.
   *
   * @example
   * ```typescript
   * // Single product
   * await aiuta.tryOn('product-123');
   *
   * // Multiple products
   * await aiuta.tryOn(['product-1', 'product-2', 'product-3']);
   *
   * // Shoes try-on (legacy bare-mode string still works)
   * await aiuta.tryOn('sneakers-42', 'shoes');
   *
   * // Options object with the product gender
   * await aiuta.tryOn('dress-7', { mode: 'general', gender: 'female' });
   *
   * // A chosen try-on type
   * await aiuta.tryOn(['top-1', 'skirt-2'], { tryOnType: 'ultra_fidelity' });
   * ```
   */
  async tryOn(productId: string | string[], options?: AiutaMode | AiutaTryOnOptions) {
    // Check if instance has been destroyed
    if (this.isDestroyed) {
      const error =
        'Cannot call tryOn() on destroyed Aiuta instance. Please create a new Aiuta instance.'
      this.logger.error(error)
      throw new Error(error)
    }

    // Support both single product and multi-item try-on
    const productIds = Array.isArray(productId) ? productId : [productId]

    if (!productIds.length || productIds.some((id) => !id || !id.length)) {
      this.logger.error('Product id(s) are not provided for Aiuta')
      return
    }

    // The second arg is overloaded: a bare mode string (legacy) or an options
    // object. Normalize both into a single options shape.
    const opts: AiutaTryOnOptions =
      typeof options === 'string' ? { mode: options } : (options ?? {})
    let mode = opts.mode ?? 'general'
    const gender = opts.gender
    const sizeFit = this.validSizeFitOptions(opts.sizeFit)

    // Partners call from untyped JS — fall back instead of breaking the flow
    if (mode !== 'general' && mode !== 'shoes') {
      this.logger.error(`Unknown try-on mode "${mode}", falling back to "general"`)
      mode = 'general'
    }

    // Likewise: an unknown try-on type is dropped, and the API picks the type
    const tryOnType = validTryOnType(opts.tryOnType) ?? undefined
    if (opts.tryOnType !== undefined && !tryOnType) {
      this.logger.error(`Unknown try-on type "${opts.tryOnType}", ignoring it`)
    }

    this.analytics.track({
      type: 'session',
      flow: 'tryOn',
      productIds,
      mode,
    })

    await this.iframeManager.ensureIframe()
    await this.messageHandler.startTryOn(productIds, mode, gender, sizeFit, tryOnType)
  }

  // Partners call from untyped JS — an incomplete sizeFit object degrades to
  // "no size & fit" instead of breaking the flow downstream
  private validSizeFitOptions(options?: AiutaSizeFitOptions): AiutaSizeFitOptions | undefined {
    if (!options) return undefined
    const { sizeChart, apiKey, partition, gender } = options
    if (
      typeof sizeChart === 'string' &&
      sizeChart.length &&
      typeof apiKey === 'string' &&
      apiKey.length &&
      typeof partition === 'string' &&
      partition.length
    ) {
      return {
        sizeChart,
        apiKey,
        partition,
        gender: typeof gender === 'string' ? gender : undefined,
      }
    }
    this.logger.error('Aiuta sizeFit options require sizeChart, apiKey and partition')
    return undefined
  }

  /**
   * Opens the standalone Size & Fit flow for a product: a short body survey
   * followed by a size recommendation. Skips try-on onboarding and consents —
   * intended for products that have a size chart but no virtual try-on.
   *
   * @param productId - Product ID the recommendation is for
   * @param options - the product's size-chart code plus the naiz.fit
   *   credentials (`sizeChart`, `apiKey`, `partition` — all required)
   * @throws Error if this instance has been destroyed. Create a new Aiuta instance instead.
   *
   * @example
   * ```typescript
   * await aiuta.sizeFit('dress-7', {
   *   sizeChart: 'brand-dresses-eu',
   *   apiKey: 'naiz-api-key',
   *   partition: 'brand',
   * });
   * ```
   */
  async sizeFit(productId: string, options: AiutaSizeFitOptions) {
    if (this.isDestroyed) {
      const error =
        'Cannot call sizeFit() on destroyed Aiuta instance. Please create a new Aiuta instance.'
      this.logger.error(error)
      throw new Error(error)
    }

    // Partners call from untyped JS — fall back instead of breaking the flow
    if (!productId || !productId.length) {
      this.logger.error('Product id is not provided for Aiuta sizeFit')
      return
    }
    const sizeFit = this.validSizeFitOptions(options)
    if (!sizeFit) return

    this.analytics.track({
      type: 'session',
      flow: 'sizeFit',
      productIds: [productId],
    })

    await this.iframeManager.ensureIframe()
    await this.messageHandler.startSizeFit(productId, sizeFit)
  }

  /**
   * Wipes all user data the SDK stores locally: uploaded photos, generation
   * history, consents, onboarding statuses and caches.
   *
   * Intended for testing and debug tooling — the user effectively becomes a
   * first-time visitor on the next try-on.
   *
   * @returns Promise that resolves when the storage has been cleared
   * @throws Error if this instance has been destroyed, or if the loaded app
   *   version does not support this method
   */
  async clearStorage() {
    if (this.isDestroyed) {
      const error =
        'Cannot call clearStorage() on destroyed Aiuta instance. Please create a new Aiuta instance.'
      this.logger.error(error)
      throw new Error(error)
    }

    await this.iframeManager.ensureIframe()
    await this.messageHandler.clearStorage()
  }

  /**
   * Cleanup method to remove iframe and release resources
   *
   * Removes the Aiuta iframe from the DOM and marks this instance as destroyed.
   * After calling destroy(), this instance cannot be used anymore.
   * Any subsequent calls to tryOn() will throw an error.
   *
   * @example
   * ```typescript
   * const aiuta = new Aiuta(config);
   * // ... use SDK
   * aiuta.destroy(); // Manual cleanup
   *
   * // This will throw an error:
   * // await aiuta.tryOn('product-123');
   *
   * // Create a new instance instead:
   * const newAiuta = new Aiuta(config);
   * await newAiuta.tryOn('product-123');
   * ```
   */
  destroy() {
    this.logger.debug('Destroying Aiuta instance')
    this.iframeManager.removeIframe()

    // Mark instance as destroyed to prevent further use
    this.isDestroyed = true
  }
}
