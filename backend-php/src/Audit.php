<?php
declare(strict_types=1);

namespace Ams;

/** Append-only audit trail. There is deliberately no update or delete. */
final class Audit
{
    /**
     * @param array<string,mixed> $actor
     * @param array<string,mixed> $old
     * @param array<string,mixed> $new
     */
    public static function log(array $actor, string $action, string $entity, int|string $entityId, array $old, array $new, string $reason, string $ip = ''): void
    {
        Db::insert('audit_auditentry', [
            'institution_id' => $actor['institution_id'], 'actor_id' => $actor['id'], 'action_type' => $action,
            'entity_name' => $entity, 'entity_id' => (string) $entityId, 'old_values' => json_encode((object) $old),
            'new_values' => json_encode((object) $new), 'reason' => $reason, 'client_ip' => $ip, 'created_at' => Db::time(),
        ]);
    }
}
