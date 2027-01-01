<?php
declare(strict_types=1);

namespace Ams;

/** Statutory attendance percentages, ported from calculate_bulk_student_attendance (RULE-ATT-001 to 003). */
final class Metrics
{
    /** Two decimals with exact ties going to the even digit, like Python's round(). */
    public static function round2(float $value): float
    {
        $eighths = $value * 8.0;
        if ($eighths === floor($eighths) && ((int) $eighths) % 2 !== 0) {
            // x.125, x.375, x.625 and x.875 are the only third-decimal ties a double can hold exactly.
            $hundredths = (int) floor($value * 100.0);
            return ($hundredths + $hundredths % 2) / 100.0;
        }
        return round($value, 2);
    }

    public static function percentage(int $attended, int $conducted): ?float
    {
        return $conducted > 0 ? self::round2($attended / $conducted * 100.0) : null;
    }

    /**
     * @param list<array<string,mixed>> $students rows with id, division_id, batch, institution_threshold
     * @return array<int,array<string,mixed>>
     */
    public static function forStudents(array $students, ?int $subjectId = null, ?float $threshold = null): array
    {
        if ($students === []) {
            return [];
        }
        $enrollments = $recorded = $byDivision = $sessions = [];
        $ids = array_map(fn (array $s): int => (int) $s['id'], $students);
        foreach (array_chunk($ids, 500) as $chunk) {
            foreach (Db::rows('SELECT student_id, division_id, start_date, end_date FROM students_divisionenrollment WHERE student_id IN (' . Db::marks($chunk) . ')', $chunk) as $e) {
                $enrollments[(int) $e['student_id']][] = $e;
            }
        }
        $where = "status = 'CONDUCTED'" . ($subjectId === null ? '' : ' AND subject_id = ?');
        foreach (Db::rows("SELECT id, division_id, session_type, batch, session_date FROM timetable_lecturesession WHERE $where", $subjectId === null ? [] : [$subjectId]) as $s) {
            $sessions[(int) $s['id']] = $s;
            $byDivision[(int) $s['division_id']][] = $s;
        }
        foreach (array_chunk($ids, 500) as $chunk) {
            $params = $subjectId === null ? $chunk : [...$chunk, $subjectId];
            $sql = "SELECT r.student_id, r.session_id, r.status FROM attendance_attendancerecord r JOIN timetable_lecturesession s ON s.id = r.session_id
                    WHERE r.student_id IN (" . Db::marks($chunk) . ") AND s.status = 'CONDUCTED'" . ($subjectId === null ? '' : ' AND s.subject_id = ?');
            foreach (Db::rows($sql, $params) as $r) {
                $recorded[(int) $r['student_id']][(int) $r['session_id']] = $r['status'];
            }
        }

        $result = [];
        foreach ($students as $student) {
            $id = (int) $student['id'];
            $marks = $recorded[$id] ?? [];
            $batch = trim((string) $student['batch']);
            $kinds = ['THEORY' => [], 'LAB' => []];
            foreach (self::baseSessions($student, $enrollments[$id] ?? [], $byDivision) as $s) {
                $sessionId = (int) $s['id'];
                $sessionBatch = trim((string) $s['batch']);
                // RULE-ATT-003: a lab counts only for the student's own batch, unless they were marked in it.
                if ($s['session_type'] !== 'LAB' || $batch === '' || $sessionBatch === '' || $sessionBatch === $batch || isset($marks[$sessionId])) {
                    $kinds[$s['session_type']][$sessionId] = true;
                }
            }
            foreach ($marks as $sessionId => $_) {
                // RULE-ATT-002: marks from a previous division stay in the record.
                $kinds[$sessions[$sessionId]['session_type']][$sessionId] = true;
            }
            $count = fn (array $set): int => count(array_filter(array_keys($set), fn (int $sid): bool => ($marks[$sid] ?? '') === 'PRESENT'));
            $theory = count($kinds['THEORY']);
            $lab = count($kinds['LAB']);
            $conducted = $theory + $lab;
            $attended = $count($kinds['THEORY']) + $count($kinds['LAB']);
            $limit = $threshold ?? (float) ($student['institution_threshold'] ?? Config::get('STATUTORY_ATTENDANCE_THRESHOLD', '75'));
            $exact = $conducted > 0 ? $attended / $conducted * 100.0 : null;
            $deficient = $exact !== null && $exact < $limit;
            $result[$id] = [
                'student_id' => $id, 'total_conducted' => $conducted, 'total_attended' => $attended, 'total_absent' => $conducted - $attended,
                'unrounded_overall' => $exact, 'overall_percentage' => self::percentage($attended, $conducted),
                'display_status' => $conducted === 0 ? 'No sessions held' : ($deficient ? 'DEFICIENT' : 'COMPLIANT'),
                'theory_conducted' => $theory, 'theory_attended' => $count($kinds['THEORY']), 'theory_percentage' => self::percentage($count($kinds['THEORY']), $theory),
                'lab_conducted' => $lab, 'lab_attended' => $count($kinds['LAB']), 'lab_percentage' => self::percentage($count($kinds['LAB']), $lab),
                'is_deficient' => $deficient, 'statutory_threshold' => $limit,
            ];
        }
        return $result;
    }

    /**
     * @param array<string,mixed> $student
     * @param list<array<string,mixed>> $enrollments
     * @param array<int,list<array<string,mixed>>> $byDivision
     * @return list<array<string,mixed>>
     */
    private static function baseSessions(array $student, array $enrollments, array $byDivision): array
    {
        if ($enrollments === []) {
            return $byDivision[(int) $student['division_id']] ?? [];
        }
        $sessions = [];
        foreach ($enrollments as $e) {
            foreach ($byDivision[(int) $e['division_id']] ?? [] as $s) {
                if ($s['session_date'] >= $e['start_date'] && ($e['end_date'] === null || $s['session_date'] <= $e['end_date'])) {
                    $sessions[(int) $s['id']] = $s;
                }
            }
        }
        return array_values($sessions);
    }

    /** @param array<string,mixed> $m @return array<string,mixed> */
    public static function summary(array $m): array
    {
        $pct = $m['overall_percentage'];
        return [
            'overall_percentage' => $pct, 'total_conducted' => $m['total_conducted'], 'total_attended' => $m['total_attended'],
            'total_absent' => $m['total_absent'], 'statutory_threshold' => $m['statutory_threshold'], 'is_deficient' => $m['is_deficient'],
            'risk_category' => $pct === null ? 'NEUTRAL' : ($m['is_deficient'] ? 'DEFAULTER' : ($pct < 80.0 ? 'WARNING' : 'COMPLIANT')),
        ];
    }
}
