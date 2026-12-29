import os
from pathlib import Path
from dotenv import load_dotenv

load_dotenv()
DATABASE_URL = os.getenv("DATABASE_URL")
if DATABASE_URL is None:
    raise ValueError("Cannot load env data!")

from sqlalchemy import create_engine,text,Column,String,Integer
engine = create_engine(DATABASE_URL)
with engine.connect() as conn:
    version = conn.execute(text("SELECT version()")).scalar_one()
    #print(version)

from sqlalchemy.orm import DeclarativeBase,sessionmaker

session_maker = sessionmaker(bind=engine)

class Base(DeclarativeBase):
    pass

class Student_DB(Base):
    __tablename__="student"
    id = Column(String,primary_key=True)
    name = Column(String,nullable=False)
    age = Column(Integer,nullable=False)
    course = Column(String,nullable=False)
    marks = Column(Integer,nullable=False)
    email = Column(String,nullable=False)

Base.metadata.create_all(bind=engine)

from pydantic import BaseModel,Field,EmailStr,field_validator,computed_field,ConfigDict
from fastapi import HTTPException

class Create_student(BaseModel):
    id : str = Field(...,examples=["S001"])
    name : str = Field(...,min_length=2,max_length=50)
    age : int  = Field(...,gt=0,lt=100)
    course : str = Field(...,max_length=50)
    marks : int = Field(...,gt=0,lt=100)
    email : EmailStr = Field(...,max_length=50)

    @field_validator("name")
    @classmethod
    def check_name(cls,value):
        if not value.replace(" ","").isalpha():
            raise ValueError("Not a Valid Name/Name is missing!")
        return value.title()
        


class Update_student(BaseModel):
    name : str| None = Field(None,min_length=2,max_length=50)
    age : int | None = Field(None,gt=0,lt=100)
    course : str | None = Field(None,max_length=50)
    marks : int | None = Field(None,gt=0,lt=100)
    email : EmailStr | None = Field(None,max_length=50)

    @field_validator("name")
    @classmethod
    def check_name(cls,value):
        if not value.replace(" ","").isalpha():
            raise ValueError("Not a Valid Name/Name is missing!")
        return value.title()

class student_response(Create_student):
    model_config = ConfigDict(from_attributes=True)

    @computed_field
    @property
    def grade(self) ->str:
        if self.marks >= 90:
            return "A+"
        elif self.marks >=80:
            return "A"
        elif self.marks >=75:
            return "B"
        elif self.marks >=50:
            return "C"
        elif self.marks >=35:
            return "D"
        else:
            return "F"


def get_db():
    db = session_maker()
    try:
        yield db

    finally:
        db.close()


from fastapi import FastAPI,Path,Query,Depends,Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.responses import HTMLResponse
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError

app = FastAPI()
BASE_DIR = Path(__file__).resolve().parent
templates = Jinja2Templates(directory=str(BASE_DIR / "templates"))
app.mount("/static", StaticFiles(directory=str(BASE_DIR / "static")), name="static")


@app.get("/", response_class=HTMLResponse)
def home(request: Request):
    return templates.TemplateResponse(
        request=request,
        name="index.html",
        context={},
    )

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"]
)


@app.get("/student/{student_id}",response_model=student_response,tags=["Get Request"])
def get_student(
    student_id : str = Path(...,description="Id of student",examples=["S001"]),
    db : Session = Depends(get_db)
):
    student = db.get(Student_DB,student_id)
    if student is None:
        raise HTTPException(status_code=404,detail=f"Student with id :'{student_id}' does not exists!")
    return student


@app.post("/create_student",response_model=student_response,status_code=201,tags=["Post Request"])
def create_student(
    student : Create_student,
    db : Session = Depends(get_db)
):
    if db.get(Student_DB,student.id):
        raise HTTPException(status_code=400,detail=f"Student with student id :'{student.id}' already exists")
    new_student = Student_DB(**student.model_dump())
    db.add(new_student)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400,detail=f"student with email : '{student.email}' already exists")

    db.refresh(new_student)
    return new_student


@app.put("/update_student/{student_id}",response_model=student_response,tags=["Put request"])
def update_student(

    update : Update_student,
    student_id : str = Path(...,description="Id of student",examples=["S001"]),
    db : Session = Depends(get_db)
):
    student = db.get(Student_DB,student_id)
    if student is None:
        raise HTTPException(status_code=404,detail=f"student with Id : '{student_id}' does not exists")

    data = update.model_dump(exclude_unset=True)

    for key,value in data.items():
        setattr(student,key,value)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=400,detail=f"student with email : '{student.email}' already exists")

    db.refresh(student)
    return student


@app.delete("/delete_student/{student_id}",tags=["Delete request"])
def delete_student(
    student_id : str = Path(...,description="Id of student",examples=["S001"]),
    db : Session = Depends(get_db)
):
    student = db.get(Student_DB,student_id)
    if student is None:
        raise HTTPException(status_code=404,detail=f"student with Id :'{student_id}' does not exists")

    db.delete(student)
    db.commit()
    return {"message": f"Student '{student_id}' deleted successfully"}

from sqlalchemy import func

SORT_FIELDS = ["marks", "age", "name"]
SORT_ORDER  = ["asc", "desc"]

@app.get("/filter",tags=["Get request"])
def get_all(
    course : str | None = Query(None,description="course of student to be filtered",examples=["python"]),
    sort_by : str | None = Query(None, description="Sort by marks, age or name"),
    order : str = Query("asc", description="asc or desc", examples=["desc"]),
    page : int  = Query(1, ge=1, description="Which page you want (start from 1)"),
    limit:int = Query(2, ge=1, le=100 , description= "How many students on one page (1 to 100)"),
    db : Session = Depends(get_db)
):
    if sort_by is not None and sort_by not in SORT_FIELDS:
        raise HTTPException(status_code=400, detail=f"Invalid sort_by '{sort_by}', Choose from {SORT_FIELDS}")
    if order not in SORT_ORDER:
        raise HTTPException(status_code=400, detail=f"Invalid order '{order}', Choose from {SORT_ORDER}")
    query = db.query(Student_DB)
    if course:
        query = query.filter(func.lower(Student_DB.course)==course.lower())

    total = query.count()

    if sort_by:
        column = getattr(Student_DB,sort_by)

        if order == "desc":
            query = query.order_by(column.desc())
        else:
            query = query.order_by(column.asc())
    else:
        query = query.order_by(Student_DB.id)

    start = (page-1) * limit
    students = query.offset(start).limit(limit).all()

    return {
        "page" : page,
        "limit" : limit,
        "total_students": total,
        "students" : students
    } 


