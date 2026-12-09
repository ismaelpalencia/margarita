type SubscriptionWindow = {
    status: string;
    periodEndsAt: Date | null;
    graceEndsAt: Date | null;
    trialEndsAt?: Date | null;
};

export function hasUsableSubscription(subscription: SubscriptionWindow | null): boolean {
    if (!subscription) return false;
    const now = Date.now();
    if (subscription.status === "ACTIVE") {
        return !subscription.periodEndsAt || subscription.periodEndsAt.getTime() > now;
    }
    if (subscription.status === "TRIALING") {
        return Boolean(subscription.trialEndsAt && subscription.trialEndsAt.getTime() > now);
    }
    return subscription.status === "GRACE_PERIOD" && Boolean(
        subscription.graceEndsAt && subscription.graceEndsAt.getTime() > now
    );
}
