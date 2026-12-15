import Foundation
import Capacitor
import StoreKit

/// The auto-renewable subscription product ids created in App Store
/// Connect (Monetization → Subscriptions), inside one subscription
/// group — must exactly match APPLE_PRO_MONTHLY_PRODUCT_ID and
/// APPLE_PRO_ANNUAL_PRODUCT_ID in src/definitions.ts.
private let proMonthlyProductId = "monthlyplan"
private let proAnnualProductId = "annualplan"
private let allowedProductIds: Set<String> = [proMonthlyProductId, proAnnualProductId]

/// Reads the optional productId argument, defaulting to monthly and only
/// allowing the two Pro products configured in App Store Connect.
private func requestedProductId(_ call: CAPPluginCall) -> String? {
    let id = call.getString("productId") ?? proMonthlyProductId
    return allowedProductIds.contains(id) ? id : nil
}

enum AppleIAPError: LocalizedError {
    case failedVerification
    case unknownProduct

    var errorDescription: String? {
        switch self {
        case .failedVerification:
            return "Apple could not verify this transaction's signature"
        case .unknownProduct:
            return "The Pro subscription product was not found in the App Store"
        }
    }
}

/// Capacitor bridge for StoreKit 2 — purchases the app's single Pro
/// subscription product and reports transactions back to JS, which is
/// responsible for confirming them with the server (verifyAppleTransaction
/// in src/utils/appleIap.functions.ts) before treating Pro as unlocked.
/// This plugin deliberately does the minimum StoreKit-side: it never
/// decides entitlement itself, since a client-side "the purchase
/// succeeded" claim is not something the server should ever trust on its
/// own (see appleIap.server.ts's doc comment on transactionToSubscriptionRow).
///
/// Registered via CAPBridgedPlugin, matching VisionBarcodeScannerPlugin's
/// pattern (works under both CocoaPods and Swift Package Manager).
@objc(AppleIAPPlugin)
public class AppleIAPPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppleIAPPlugin"
    public let jsName = "AppleIAP"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "getProduct", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "purchase", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restorePurchases", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "presentCodeRedemption", returnType: CAPPluginReturnPromise),
    ]

    private var updatesTask: Task<Void, Never>?

    @objc override public func load() {
        // Transaction.updates delivers renewals, and purchases resolved
        // after being pending (e.g. Ask to Buy approval) or made on
        // another of the user's devices — none of which happen inside a
        // purchase() call, so this has to be observed for as long as the
        // plugin exists, not just while a purchase is in flight.
        updatesTask = Task { [weak self] in
            for await update in Transaction.updates {
                await self?.handle(update: update)
            }
        }
    }

    deinit {
        updatesTask?.cancel()
    }

    @objc func getProduct(_ call: CAPPluginCall) {
        guard let productId = requestedProductId(call) else {
            call.reject(AppleIAPError.unknownProduct.localizedDescription)
            return
        }
        Task {
            do {
                let products = try await Product.products(for: [productId])
                guard let product = products.first else {
                    call.reject(AppleIAPError.unknownProduct.localizedDescription)
                    return
                }
                var payload: [String: Any] = [
                    "id": product.id,
                    "displayName": product.displayName,
                    "description": product.description,
                    "price": NSDecimalNumber(decimal: product.price).doubleValue,
                    "displayPrice": product.displayPrice,
                ]
                // The app only advertises a free trial when App Store
                // Connect actually has an introductory offer on this
                // product AND this Apple ID is still eligible for it
                // (Guideline 3.1.2 — the paywall must match the sheet).
                if let subscription = product.subscription,
                   let offer = subscription.introductoryOffer {
                    let eligible = await subscription.isEligibleForIntroOffer
                    payload["introOffer"] = [
                        "paymentMode": introPaymentMode(offer.paymentMode),
                        "periodValue": offer.period.value,
                        "periodUnit": periodUnit(offer.period.unit),
                        "periodCount": offer.periodCount,
                        "displayPrice": offer.displayPrice,
                        "eligible": eligible,
                    ] as [String: Any]
                }
                call.resolve(payload)
            } catch {
                call.reject("Could not load the Pro subscription product: \(error.localizedDescription)")
            }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard let appAccountTokenString = call.getString("appAccountToken"),
              let appAccountToken = UUID(uuidString: appAccountTokenString) else {
            call.reject("A valid appAccountToken (the signed-in user's id) is required")
            return
        }
        guard let productId = requestedProductId(call) else {
            call.reject(AppleIAPError.unknownProduct.localizedDescription)
            return
        }

        Task {
            do {
                let products = try await Product.products(for: [productId])
                guard let product = products.first else {
                    call.reject(AppleIAPError.unknownProduct.localizedDescription)
                    return
                }

                let result = try await product.purchase(options: [.appAccountToken(appAccountToken)])

                switch result {
                case .success(let verification):
                    let transaction = try checkVerified(verification)
                    await transaction.finish()
                    call.resolve(resultPayload(for: transaction))
                case .userCancelled:
                    call.reject("Purchase cancelled", "userCancelled")
                case .pending:
                    call.reject(
                        "Purchase is pending approval (e.g. Ask to Buy) and hasn't completed yet",
                        "pending"
                    )
                @unknown default:
                    call.reject("Unknown purchase result")
                }
            } catch {
                call.reject("Purchase failed: \(error.localizedDescription)")
            }
        }
    }

    @objc func restorePurchases(_ call: CAPPluginCall) {
        Task {
            do {
                try await AppStore.sync()

                var transactions: [[String: Any]] = []
                for await result in Transaction.currentEntitlements {
                    guard let transaction = try? checkVerified(result) else { continue }
                    transactions.append(resultPayload(for: transaction))
                }
                call.resolve(["transactions": transactions])
            } catch {
                call.reject("Could not restore purchases: \(error.localizedDescription)")
            }
        }
    }

    /// Shows Apple's own "Redeem Code" sheet so a parent can enter an
    /// offer code made in App Store Connect. Apple runs the whole
    /// redemption; the app never sees or checks the code itself
    /// (Guideline 3.1.1). Resolves once the sheet closes with every
    /// currently-entitled transaction, which JS reports to the server the
    /// same way "Restore purchases" does, so the redeemed subscription is
    /// attached to the signed-in account.
    @objc func presentCodeRedemption(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = self.bridge?.viewController?.view.window?.windowScene else {
                call.reject("Could not open the App Store code sheet")
                return
            }
            do {
                try await AppStore.presentOfferCodeRedeemSheet(in: scene)
                var transactions: [[String: Any]] = []
                for await result in Transaction.currentEntitlements {
                    guard let transaction = try? checkVerified(result) else { continue }
                    transactions.append(resultPayload(for: transaction))
                }
                call.resolve(["transactions": transactions])
            } catch {
                call.reject("Could not open the App Store code sheet: \(error.localizedDescription)")
            }
        }
    }

    private func handle(update: VerificationResult<Transaction>) async {
        guard let transaction = try? checkVerified(update) else { return }
        notifyListeners("transactionUpdate", data: resultPayload(for: transaction))
        await transaction.finish()
    }

    private func resultPayload(for transaction: Transaction) -> [String: Any] {
        [
            "transactionId": String(transaction.id),
            "originalTransactionId": String(transaction.originalID),
            "productId": transaction.productID,
            "environment": transaction.environment == .sandbox ? "sandbox" : "live",
        ]
    }

    private func introPaymentMode(_ mode: Product.SubscriptionOffer.PaymentMode) -> String {
        switch mode {
        case .freeTrial: return "freeTrial"
        case .payAsYouGo: return "payAsYouGo"
        case .payUpFront: return "payUpFront"
        default: return "other"
        }
    }

    private func periodUnit(_ unit: Product.SubscriptionPeriod.Unit) -> String {
        switch unit {
        case .day: return "day"
        case .week: return "week"
        case .month: return "month"
        case .year: return "year"
        @unknown default: return "day"
        }
    }

    private func checkVerified<T>(_ result: VerificationResult<T>) throws -> T {
        switch result {
        case .unverified:
            throw AppleIAPError.failedVerification
        case .verified(let safe):
            return safe
        }
    }
}
