"""
API router aggregator for v1.
"""

from fastapi import APIRouter

from backend.api.v1.routes import (
    analysis,
    analysis_updates,
    clusters,
    comparative_report,
    label_candidates,
    descriptors,
    distances,
    jobs,
    hotspots,
    experimental_benchmarks,
    metastable,
    projects,
    reference,
    results,
    states,
    systems,
)


api_router = APIRouter()
api_router.include_router(projects.router)
api_router.include_router(systems.router)
api_router.include_router(reference.router)
api_router.include_router(states.router)
api_router.include_router(descriptors.router)
api_router.include_router(distances.router)
api_router.include_router(hotspots.router)
api_router.include_router(experimental_benchmarks.router)
api_router.include_router(comparative_report.router)
api_router.include_router(label_candidates.router)
api_router.include_router(metastable.router)
api_router.include_router(clusters.router)
api_router.include_router(analysis.router)
api_router.include_router(analysis_updates.router)
api_router.include_router(jobs.router)
api_router.include_router(results.router)
