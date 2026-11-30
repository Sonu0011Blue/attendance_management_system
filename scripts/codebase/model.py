"""
Canonical Data Model for College Attendance Management System Codebase Intelligence.

Defines the core entity types, relationship types, confidence levels, and graph representation
shared between the Codebase Index, Knowledge Graph, and Shotgun Graph (Change Impact Analysis).
"""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional, Set


class EntityType(str, Enum):
    FILE = "FILE"
    MODULE = "MODULE"
    CLASS = "CLASS"
    FUNCTION = "FUNCTION"
    ENDPOINT = "ENDPOINT"
    FRONTEND_COMPONENT = "FRONTEND_COMPONENT"
    FRONTEND_STORE = "FRONTEND_STORE"
    FRONTEND_API_CLIENT = "FRONTEND_API_CLIENT"
    DB_MODEL = "DB_MODEL"
    MIGRATION = "MIGRATION"
    BUSINESS_RULE = "BUSINESS_RULE"
    USER_ROLE = "USER_ROLE"
    CONFIG_VAR = "CONFIG_VAR"
    DOCKER_SERVICE = "DOCKER_SERVICE"
    TEST = "TEST"
    DOCUMENT = "DOCUMENT"
    ADR = "ADR"


class RelationType(str, Enum):
    IMPORTS = "IMPORTS"                       # File -> File
    CALLS = "CALLS"                           # Function/Method -> Function/Method
    EXTENDS = "EXTENDS"                       # Class -> Class
    EXPOSES_ENDPOINT = "EXPOSES_ENDPOINT"     # View/ViewSet -> Route/Endpoint
    CALLS_API = "CALLS_API"                   # Frontend Component/Lib -> Route/Endpoint
    USES_SERVICE = "USES_SERVICE"             # View/Handler -> Service function
    QUERIES_MODEL = "QUERIES_MODEL"           # Service/View -> DB Model
    RELATES_TO_MODEL = "RELATES_TO_MODEL"     # DB Model -> DB Model (FK, M2M)
    MIGRATES_MODEL = "MIGRATES_MODEL"         # Migration -> DB Model
    ENFORCES_RULE = "ENFORCES_RULE"           # Service/View/Model -> BusinessRule
    RESTRICTED_TO_ROLE = "RESTRICTED_TO_ROLE" # Endpoint/View/Service -> UserRole
    TESTED_BY = "TESTED_BY"                   # Any Entity -> Test
    DOCUMENTED_IN = "DOCUMENTED_IN"           # Any Entity -> Document/ADR
    CONFIGURED_BY = "CONFIGURED_BY"           # Code -> Config Variable
    SERVICED_BY = "SERVICED_BY"               # Component -> DockerService


class Confidence(str, Enum):
    STATIC = "STATIC"         # Discovered deterministically via static AST analysis
    FRAMEWORK = "FRAMEWORK"   # Derived from framework constructs (Django URLs, serializers, models)
    CURATED = "CURATED"       # Explicitly curated architectural rule, business policy, or invariant
    INFERRED = "INFERRED"     # Heuristic or naming convention match (confidence < 1.0)


class RiskLevel(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


@dataclass
class Entity:
    id: str
    name: str
    type: EntityType
    file_path: Optional[str] = None
    line_number: Optional[int] = None
    description: Optional[str] = None
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        data = asdict(self)
        data["type"] = self.type.value
        return data

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> Entity:
        data_copy = dict(data)
        data_copy["type"] = EntityType(data_copy["type"])
        return cls(**data_copy)


@dataclass
class Relationship:
    source_id: str
    target_id: str
    type: RelationType
    confidence: Confidence = Confidence.STATIC
    confidence_score: float = 1.0
    description: Optional[str] = None
    evidence: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        data = asdict(self)
        data["type"] = self.type.value
        data["confidence"] = self.confidence.value
        return data

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> Relationship:
        data_copy = dict(data)
        data_copy["type"] = RelationType(data_copy["type"])
        data_copy["confidence"] = Confidence(data_copy["confidence"])
        return cls(**data_copy)


class CodebaseGraph:
    """Canonical graph representation of entities and directed relationships."""

    def __init__(self):
        self.entities: Dict[str, Entity] = {}
        self.outgoing: Dict[str, List[Relationship]] = {}  # source_id -> [Relationship]
        self.incoming: Dict[str, List[Relationship]] = {}  # target_id -> [Relationship]

    def add_entity(self, entity: Entity) -> None:
        self.entities[entity.id] = entity
        if entity.id not in self.outgoing:
            self.outgoing[entity.id] = []
        if entity.id not in self.incoming:
            self.incoming[entity.id] = []

    def add_relationship(self, rel: Relationship) -> None:
        # Auto-create minimal placeholder entities if they don't exist yet
        if rel.source_id not in self.entities:
            self.entities[rel.source_id] = Entity(
                id=rel.source_id,
                name=rel.source_id.split(":")[-1],
                type=EntityType.FILE,
            )
            self.outgoing[rel.source_id] = []
            self.incoming[rel.source_id] = []

        if rel.target_id not in self.entities:
            self.entities[rel.target_id] = Entity(
                id=rel.target_id,
                name=rel.target_id.split(":")[-1],
                type=EntityType.FILE,
            )
            self.outgoing[rel.target_id] = []
            self.incoming[rel.target_id] = []

        # Deduplicate relationships
        existing = [
            r for r in self.outgoing.get(rel.source_id, [])
            if r.target_id == rel.target_id and r.type == rel.type
        ]
        if not existing:
            self.outgoing[rel.source_id].append(rel)
            self.incoming[rel.target_id].append(rel)

    def get_entity(self, entity_id: str) -> Optional[Entity]:
        return self.entities.get(entity_id)

    def get_outgoing(self, entity_id: str, rel_type: Optional[RelationType] = None) -> List[Relationship]:
        rels = self.outgoing.get(entity_id, [])
        if rel_type:
            return [r for r in rels if r.type == rel_type]
        return rels

    def get_incoming(self, entity_id: str, rel_type: Optional[RelationType] = None) -> List[Relationship]:
        rels = self.incoming.get(entity_id, [])
        if rel_type:
            return [r for r in rels if r.type == rel_type]
        return rels

    def find_entities_by_type(self, entity_type: EntityType) -> List[Entity]:
        return [e for e in self.entities.values() if e.type == entity_type]

    def find_entities_by_file(self, file_path: str) -> List[Entity]:
        norm = file_path.replace("\\", "/").lstrip("./")
        return [
            e for e in self.entities.values()
            if e.file_path and e.file_path.replace("\\", "/").lstrip("./") == norm
        ]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "version": "1.0.0",
            "entity_count": len(self.entities),
            "relationship_count": sum(len(r) for r in self.outgoing.values()),
            "entities": {k: v.to_dict() for k, v in sorted(self.entities.items())},
            "relationships": [
                rel.to_dict()
                for rels in self.outgoing.values()
                for rel in rels
            ],
        }

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> CodebaseGraph:
        graph = cls()
        for entity_data in data.get("entities", {}).values():
            graph.add_entity(Entity.from_dict(entity_data))
        for rel_data in data.get("relationships", []):
            graph.add_relationship(Relationship.from_dict(rel_data))
        return graph

    def save(self, file_path: str) -> None:
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(self.to_dict(), f, indent=2, sort_keys=True)

    @classmethod
    def load(cls, file_path: str) -> CodebaseGraph:
        with open(file_path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return cls.from_dict(data)
