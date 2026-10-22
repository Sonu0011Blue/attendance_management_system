from rest_framework.throttling import UserRateThrottle, AnonRateThrottle

class HeavyAggregationThrottle(UserRateThrottle):
    """
    NEW-06: Scoped rate throttle for compute-heavy attendance aggregation endpoints.
    Protects database CPU from automated polling loops and potential DoS.
    """
    scope = 'heavy_aggregation'
