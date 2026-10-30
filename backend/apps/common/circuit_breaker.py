"""
Circuit Breaker Pattern for External Dependencies & Fragile Services (RELIAB-CB-01).

Prevents cascading failures and resource starvation when third-party services
(e.g., SMTP servers, external webhooks, heavy compute modules) fail or time out.

States:
- CLOSED: Requests pass through normally. Consecutive failures increment a counter.
- OPEN: Requests fail fast immediately without making downstream network calls.
- HALF_OPEN: After a cooldown timeout, allows a single probe request to test recovery.
"""
import time
import logging
import threading
from typing import Dict, Any, Optional

logger = logging.getLogger('apps.circuit_breaker')


class CircuitOpenException(Exception):
    """Raised when an operation is attempted while the circuit breaker is OPEN."""
    def __init__(self, breaker_name: str, cooldown_remaining: float):
        super().__init__(
            f"Circuit breaker '{breaker_name}' is OPEN. "
            f"Failing fast. Retry in {cooldown_remaining:.1f}s."
        )
        self.breaker_name = breaker_name
        self.cooldown_remaining = cooldown_remaining


class CircuitBreaker:
    """Thread-safe circuit breaker implementation."""
    STATE_CLOSED = "CLOSED"
    STATE_OPEN = "OPEN"
    STATE_HALF_OPEN = "HALF_OPEN"

    def __init__(
        self,
        name: str,
        failure_threshold: int = 3,
        recovery_timeout: float = 60.0
    ):
        self.name = name
        self.failure_threshold = failure_threshold
        self.recovery_timeout = recovery_timeout
        self._state = self.STATE_CLOSED
        self._failure_count = 0
        self._last_failure_time = 0.0
        self._last_state_change = time.time()
        self._lock = threading.Lock()

    @property
    def state(self) -> str:
        with self._lock:
            if self._state == self.STATE_OPEN:
                elapsed = time.time() - self._last_failure_time
                if elapsed >= self.recovery_timeout:
                    self._state = self.STATE_HALF_OPEN
                    self._last_state_change = time.time()
                    logger.info("CircuitBreaker '%s' entered HALF_OPEN (probing recovery).", self.name)
            return self._state

    def can_execute(self) -> bool:
        """Determines whether a call should be allowed to proceed."""
        current_state = self.state
        if current_state == self.STATE_CLOSED:
            return True
        if current_state == self.STATE_HALF_OPEN:
            return True
        # OPEN: reject
        return False

    def record_success(self) -> None:
        """Records a successful operation, resetting the breaker to CLOSED."""
        with self._lock:
            if self._state in (self.STATE_HALF_OPEN, self.STATE_OPEN):
                logger.info("CircuitBreaker '%s' recovered -> transitioning to CLOSED.", self.name)
            self._state = self.STATE_CLOSED
            self._failure_count = 0
            self._last_state_change = time.time()

    def record_failure(self, error: Optional[Exception] = None) -> None:
        """Records a failed operation. Trips to OPEN if failure threshold is met."""
        with self._lock:
            self._failure_count += 1
            self._last_failure_time = time.time()
            if self._state == self.STATE_HALF_OPEN or self._failure_count >= self.failure_threshold:
                self._state = self.STATE_OPEN
                self._last_state_change = time.time()
                logger.warning(
                    "CircuitBreaker '%s' tripped to OPEN after %d consecutive failures. "
                    "Cooldown: %.1fs. Error: %s",
                    self.name, self._failure_count, self.recovery_timeout, str(error)
                )

    def reset(self) -> None:
        """Manually resets the circuit breaker to CLOSED."""
        with self._lock:
            self._state = self.STATE_CLOSED
            self._failure_count = 0
            self._last_failure_time = 0.0
            self._last_state_change = time.time()

    def get_status(self) -> Dict[str, Any]:
        """Returns the current state and operational metrics of the circuit breaker."""
        with self._lock:
            elapsed = time.time() - self._last_failure_time
            cooldown_remaining = max(0.0, self.recovery_timeout - elapsed) if self._state == self.STATE_OPEN else 0.0
            return {
                'name': self.name,
                'state': self._state,
                'failure_count': self._failure_count,
                'failure_threshold': self.failure_threshold,
                'recovery_timeout_seconds': self.recovery_timeout,
                'cooldown_remaining_seconds': round(cooldown_remaining, 1),
                'last_state_change': self._last_state_change,
            }


_REGISTRY: Dict[str, CircuitBreaker] = {}
_REGISTRY_LOCK = threading.Lock()


def get_circuit_breaker(
    name: str,
    failure_threshold: int = 3,
    recovery_timeout: float = 60.0
) -> CircuitBreaker:
    """Returns or initializes a named circuit breaker singleton."""
    with _REGISTRY_LOCK:
        if name not in _REGISTRY:
            _REGISTRY[name] = CircuitBreaker(
                name=name,
                failure_threshold=failure_threshold,
                recovery_timeout=recovery_timeout
            )
        return _REGISTRY[name]


def get_all_circuit_breakers() -> Dict[str, Dict[str, Any]]:
    """Returns a dictionary containing the status of all registered circuit breakers."""
    with _REGISTRY_LOCK:
        return {name: cb.get_status() for name, cb in _REGISTRY.items()}
