import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAppDispatch, useAppSelector } from '@/store/store'
import { appSlice } from '@/store/slices/appSlice'
import { sizeFitSlice } from '@/store/slices/sizeFitSlice'
import { tryOnSlice } from '@/store/slices/tryOnSlice'
import { uploadsSlice } from '@/store/slices/uploadsSlice'
import { isAppVisibleSelector } from '@/store/slices/appSlice'
import { useAlert, useLogger } from '@/contexts'
import { AiutaAppRpc } from '@lib/rpc'
import type { SizeFitRequestOptions, TryOnRequestOptions } from '@lib/rpc'
import { validTryOnType, type AiutaMode } from '@lib/config'
import { runClearStorage } from '@/utils/debug/clearStorageRegistry'

declare const __APP_VERSION__: string

/**
 * Delay for iframe appearance animation
 * Allows DOM to fully render before triggering CSS transition
 */
const SHOW_DELAY = 200

/**
 * Hook for RPC initialization and management
 */
export const useRpcInitialization = () => {
  const dispatch = useAppDispatch()
  const navigate = useNavigate()
  const logger = useLogger()
  const { closeAlert } = useAlert()
  const [rpc, setRpc] = useState<AiutaAppRpc | null>(null)
  const isAppVisible = useAppSelector(isAppVisibleSelector)

  // Use ref to track initialization in progress (React 18 Strict Mode protection)
  const isInitializingRef = useRef(false)

  useEffect(() => {
    // Prevent multiple initialization attempts (handles React 18 Strict Mode double-invoke)
    if (rpc || isInitializingRef.current) {
      return
    }

    isInitializingRef.current = true

    const initializeRpc = async () => {
      try {
        const showApp = (route = '/') => {
          // Close any active alerts when showing app
          closeAlert()

          // Reset transient picker UI so a fresh open never restores a sheet
          // that was left open in a previous session (e.g. "Change photo")
          dispatch(uploadsSlice.actions.setIsBottomSheetOpen(false))

          // Navigate to the entry route, clearing history. '/' runs the
          // initial-route logic (onboarding etc.); a direct route skips it.
          navigate(route, { replace: true })

          // Delay to ensure iframe and AppContainer are fully rendered
          // This prevents size flickering during CSS transition
          setTimeout(() => {
            dispatch(appSlice.actions.setIsAppVisible(true))
          }, SHOW_DELAY)
        }

        const rpc = new AiutaAppRpc({
          context: { appVersion: __APP_VERSION__ },
          handlers: {
            tryOn: async (
              productIds: string | string[],
              mode?: AiutaMode,
              options?: TryOnRequestOptions,
            ) => {
              try {
                // Support both single and multi-item try-on (backward compatibility)
                const productIdsArray = Array.isArray(productIds) ? productIds : [productIds]

                // Older SDKs omit the mode; unknown values degrade to 'general'.
                // Dispatch before showApp() so the initial-route decision sees it.
                dispatch(tryOnSlice.actions.setMode(mode === 'shoes' ? 'shoes' : 'general'))

                // Product gender → default predefined-model category for this
                // try-on. Reset to null when absent so it doesn't leak into a
                // later request that carried no gender.
                dispatch(tryOnSlice.actions.setPreferredCategoryId(options?.gender ?? null))

                // Size & Fit context → the results screen offers "Find your
                // size". Reset likewise when the request carried none.
                dispatch(tryOnSlice.actions.setSizeFitOptions(options?.sizeFit ?? null))

                // Try-on type → try_on_type of the operation. Only a known
                // value is kept, and it resets to null when absent, so a later
                // request without a type lets the API pick again.
                dispatch(tryOnSlice.actions.setTryOnType(validTryOnType(options?.tryOnType)))

                // Show app when tryOn is called
                showApp()

                // Update productIds in tryOnSlice
                dispatch(tryOnSlice.actions.setProductIds(productIdsArray))

                return // Explicitly return to complete the Promise
              } catch (error) {
                logger.error('[RPC APP] Error in tryOn handler:', error)
                throw error // Re-throw so RPC can handle the error
              }
            },
            sizeFit: async (productId: string, options: SizeFitRequestOptions) => {
              try {
                dispatch(
                  sizeFitSlice.actions.startSession({
                    productId,
                    options,
                    origin: 'standalone',
                  }),
                )

                // Straight to the survey — never through HomePageRouter, so
                // onboarding and consents don't apply to this flow
                showApp('/size-fit')
              } catch (error) {
                logger.error('[RPC APP] Error in sizeFit handler:', error)
                throw error
              }
            },
            // Delegates to the implementation registered by ClearStorageBridge
            // (the storage/query providers mount below this hook)
            clearStorage: () => runClearStorage(),
          },
        })

        await rpc.connect()
        setRpc(rpc)
      } catch (error) {
        logger.error('[RPC APP] Failed to initialize RPC', error)
        isInitializingRef.current = false // Reset on error to allow retry
      }
    }

    initializeRpc()
  }, [dispatch, navigate, closeAlert, rpc, logger]) // Add rpc to dependencies

  // Sync iframe interactivity with app visibility
  useEffect(() => {
    if (rpc) {
      rpc.sdk.setInteractive(isAppVisible)
    }
  }, [rpc, isAppVisible])

  return { rpc }
}
