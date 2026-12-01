"""Connect the reviewed pure calculator to an already owned document."""

from app.analysis.projections import build_bank_projections
from app.db.errors import UnsupportedDocumentType
from app.db.parsed_models import ParsedBankStatement
from app.db.parsed_read_models import ParsedDocumentContext
from app.schemas.common import DocumentType
from app.schemas.projection_responses import WorkspaceProjectionsResponse


def build_workspace_projections(
    context: ParsedDocumentContext, *, months: int = 3
) -> WorkspaceProjectionsResponse:
    if context.workspace.document_type != DocumentType.BANK_STATEMENT:
        raise UnsupportedDocumentType()
    if not isinstance(context.parsed_json, ParsedBankStatement):
        raise ValueError("The owned context must contain a bank statement.")
    result = build_bank_projections(
        context.parsed_json.model_dump(mode="python"), months=months
    )
    payload = WorkspaceProjectionsResponse(
        **result,
        workspace_id=context.workspace.id,
        document_id=context.document_id,
    )
    if len(payload.points) != months:
        raise ValueError("The projection horizon must match the request.")
    return payload
