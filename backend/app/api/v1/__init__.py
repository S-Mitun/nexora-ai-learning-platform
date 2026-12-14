"""API v1 router bundle."""

from fastapi import APIRouter

from app.api.v1.academics import prefs_router as preferences_router
from app.api.v1.academics import router as academics_router
from app.api.v1.ai import router as ai_router
from app.api.v1.analytics import router as analytics_router
from app.api.v1.assistant import router as assistant_router
from app.api.v1.coach import router as coach_router
from app.api.v1.curriculum import router as curriculum_router
from app.api.v1.documents import router as documents_router
from app.api.v1.gaps import router as gaps_router
from app.api.v1.health import router as health_router
from app.api.v1.jobs import router as jobs_router
from app.api.v1.knowledge import router as knowledge_router
from app.api.v1.labs import router as labs_router
from app.api.v1.maps import router as maps_router
from app.api.v1.materials import router as materials_router
from app.api.v1.notes import router as notes_router
from app.api.v1.pathways import router as pathways_router
from app.api.v1.practice import router as practice_router
from app.api.v1.privacy import router as privacy_router
from app.api.v1.revision import router as revision_router
from app.api.v1.search import router as search_router
from app.api.v1.subjects import router as subjects_router
from app.api.v1.system import router as system_router
from app.api.v1.users import router as users_router
from app.api.v1.workspace import router as workspace_router

api_v1_router = APIRouter()
api_v1_router.include_router(health_router, tags=["Health"])
api_v1_router.include_router(system_router, tags=["System"])
api_v1_router.include_router(users_router, tags=["Users"])
api_v1_router.include_router(privacy_router, tags=["Privacy"])
api_v1_router.include_router(preferences_router, tags=["Users"])
api_v1_router.include_router(academics_router, tags=["Academics"])
api_v1_router.include_router(workspace_router, tags=["Workspace"])
api_v1_router.include_router(subjects_router, tags=["Subjects"])
api_v1_router.include_router(curriculum_router, tags=["Curriculum"])
api_v1_router.include_router(documents_router, tags=["Document understanding"])
api_v1_router.include_router(materials_router, tags=["Materials"])
api_v1_router.include_router(ai_router, tags=["AI services"])
api_v1_router.include_router(knowledge_router, tags=["Topic knowledge"])
api_v1_router.include_router(jobs_router, tags=["Background work & notifications"])
api_v1_router.include_router(analytics_router, tags=["Progress"])
api_v1_router.include_router(search_router, tags=["Search"])
api_v1_router.include_router(assistant_router, tags=["AI Study Assistant"])
api_v1_router.include_router(notes_router, tags=["Notes"])
api_v1_router.include_router(practice_router, tags=["Practice"])
api_v1_router.include_router(gaps_router, tags=["Gap Map"])
api_v1_router.include_router(coach_router, tags=["Answer coach"])
api_v1_router.include_router(revision_router, tags=["Revision"])
api_v1_router.include_router(labs_router, tags=["Virtual Labs"])
api_v1_router.include_router(maps_router, tags=["Mind maps"])
api_v1_router.include_router(pathways_router, tags=["Learning Pathways"])
