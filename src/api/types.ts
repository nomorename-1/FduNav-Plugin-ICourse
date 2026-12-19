export interface IcourseCourse {
    id: string
    title: string
    teacher: string
    term?: string
    department?: string
}

export interface IcourseLecture {
    id: string
    title: string
    date: string
    lecturer?: string
    playback: string
}

export interface TranscriptSegment {
    start: number
    end: number
    text: string
}

export interface PptSlide {
    order: number
    at?: string
    seconds?: number
    imageUrl: string
    text?: string
    label?: string
}

export interface CourseListPage {
    total: number
    list: IcourseCourse[]
}

export interface CourseDetail {
    title: string
    teacher: string
    code?: string
    department?: string
    lectures: IcourseLecture[]
}

export interface SubVideo {
    url: string
    type?: string
    duration?: number
    thumb?: string
}

export interface SubInfo {
    open: boolean
    reason?: string
    duration?: number
    videoUrl?: string
    videos?: SubVideo[]
    isM3u8?: boolean
}
