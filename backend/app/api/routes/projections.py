"""Read deterministic projections for a bank statement owned by the caller."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response

from app.analysis.projections import ProjectionUnavailable
from app.api.workspace_dependencies import Repository, read_owned_document
from app.db.errors import UnsupportedDocumentType
from app.schemas.error_responses import ErrorResponse
from app.schemas.projection_responses import WorkspaceProjectionsResponse
from app.services.workspace_projections import build_workspace_projections

router = APIRouter(prefix="/workspaces", tags=["workspaces"])

READINESS_MESSAGES = {
    "insufficient_history": "At least three complete calendar months of statement history are required.",
    "projection_not_ready": "Statement data is not ready for projections.",
}


@router.get(
    "/{workspace_id}/projections",
    response_model=WorkspaceProjectionsResponse,
    responses={
        401: {"model": ErrorResponse, "description": "Authentication required."},
        404: {"model": ErrorResponse, "description": "Workspace not found."},
        409: {
            "model": ErrorResponse,
            "description": "Document type, readiness or statement history prevents projections.",
        },
        503: {"model": ErrorResponse, "description": "Projection data is unavailable."},
    },
)
async def get_workspace_projections(
    workspace_id: UUID,
    repository: Repository,
    months: Annotated[int, Query(ge=1, le=6)] = 3,
) -> Response:
    context = await read_owned_document(workspace_id, repository)
    # Preserve owned-reader errors; sanitize only calculation/serialization failures.
    try:
        payload = build_workspace_projections(context, months=months)
        return Response(content=payload.to_wire_json(), media_type="application/json")
    except UnsupportedDocumentType:
        raise HTTPException(
            status_code=409,
            detail={
                "code": "unsupported_document_type",
                "message": "Projections are available only for bank statements.",
            },
        ) from None
    except ProjectionUnavailable as exc:
        if exc.code in READINESS_MESSAGES:
            raise HTTPException(
                status_code=409,
                detail={"code": exc.code, "message": READINESS_MESSAGES[exc.code]},
            ) from None
    except Exception:
        pass
    raise HTTPException(
        status_code=503,
        detail={
            "code": "projections_unavailable",
            "message": "Projection data could not be confirmed.",
        },
    ) from None
