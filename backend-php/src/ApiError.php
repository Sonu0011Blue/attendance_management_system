<?php
declare(strict_types=1);

namespace Ams;

final class ApiError extends \RuntimeException
{
    /** @param array<string,mixed> $extra additional keys inside the `error` object */
    public function __construct(
        public readonly int $status,
        public readonly string $errorCode,
        string $message,
        public readonly array $extra = [],
    ) {
        parent::__construct($message);
    }

    public static function denied(string $message = 'You do not have permission to perform this action.'): self
    {
        return new self(403, 'PERMISSION_DENIED', $message);
    }

    public static function notFound(string $message = 'Not found.'): self
    {
        return new self(404, 'NOT_FOUND', $message);
    }

    /** @param array<string,mixed>|null $details */
    public static function invalid(string $message, ?array $details = null): self
    {
        return new self(400, 'VALIDATION_ERROR', $message, $details === null ? [] : ['details' => $details]);
    }

    /** @return array<string,mixed> */
    public function body(): array
    {
        return [
            'success' => false,
            'error' => $this->extra + [
                'code' => $this->errorCode,
                'message' => $this->getMessage(),
                'incident_id' => null,
                'retryable' => $this->status === 429 || $this->status === 503,
                'details' => null,
            ],
            'timestamp' => gmdate('Y-m-d\TH:i:s+00:00'),
        ];
    }
}
